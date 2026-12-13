"""Сессия с лентой: вход по ключу, паспорт устройства и заливка прошивки."""

from __future__ import annotations

import asyncio
import hashlib
import logging

from mibendclear.crypto import AuthRejected, CryptoBox, SessionKeys, random_nonce
from mibendclear.firmware import TYPE_FIRMWARE, build_upload_blob, split_upload_parts
from mibendclear.framing import V1Link
from mibendclear.proto import (
    Command,
    ProtoError,
    command_auth_confirm,
    command_battery,
    command_device_info,
    command_firmware_install,
    command_nonce,
    command_upload_request,
    companion_device,
    decode_command,
)

log = logging.getLogger(__name__)


class SessionError(Exception):
    pass


class BandSession:
    def __init__(self, command_tx: V1Link, command_rx: V1Link, upload: V1Link, box: CryptoBox) -> None:
        self.command_tx = command_tx
        self.command_rx = command_rx
        self.upload = upload
        self.box = box
        self._inbox = command_tx.inbox
        self._pending: list[Command] = []
        if self._inbox is None or command_rx.inbox is not self._inbox:
            raise SessionError("командные каналы должны делить одну очередь")

    async def authenticate(
        self,
        auth_key: bytes,
        *,
        phone_nonce: bytes | None = None,
        phone_name: str = "MiBendClear",
        region: str = "RU",
        api_level: float = 34.0,
    ) -> None:
        nonce = phone_nonce if phone_nonce is not None else random_nonce()
        if len(nonce) != 16:
            raise SessionError("nonce телефона должен быть 16 байт")
        self.box.ready = False
        self.box.keys = None
        await self.command_tx.send(command_nonce(nonce))
        reply = await self._wait(1, 26, 15)
        if not reply.watch_nonce or not reply.watch_hmac or len(reply.watch_nonce) != 16:
            raise SessionError("лента не прислала nonce")
        keys = SessionKeys.from_nonces(auth_key, nonce, reply.watch_nonce)
        try:
            keys.confirm_watch(nonce, reply.watch_nonce, reply.watch_hmac)
        except AuthRejected as exc:
            raise SessionError(
                "ключ не подошёл. Нужен ключ именно этой ленты из своего Mi Fitness, 16 байт."
            ) from exc
        self.box.keys = keys
        sealed = keys.seal_to_watch(companion_device(phone_name, region, api_level), 0)
        confirm = command_auth_confirm(keys.encrypted_nonces(nonce, reply.watch_nonce), sealed)
        await self.command_tx.send(confirm)
        done = await self._wait(1, 27, 15)
        if done.auth_status not in (None, 1) and done.subtype != 27:
            raise SessionError(f"лента не подтвердила вход, статус {done.auth_status}")
        self.box.ready = True
        self.command_tx.reset_index()
        self.command_rx.reset_index()
        self.upload.reset_index()
        log.info("вход выполнен, дальше канал шифруется")

    async def read_device_info(self):
        await self.command_tx.send(command_device_info())
        reply = await self._wait(2, 2, 12)
        if reply.device is None:
            raise SessionError("лента не прислала модель и прошивку")
        return reply.device

    async def read_battery(self):
        await self.command_tx.send(command_battery())
        reply = await self._wait(2, 1, 12)
        if reply.battery is None:
            raise SessionError("лента не прислала заряд")
        return reply.battery

    async def install_firmware(self, image: bytes, version: str, on_progress=None) -> None:
        if not self.box.ready or self.box.keys is None:
            raise SessionError("сначала нужен успешный вход")
        if not version:
            raise SessionError("пустая версия прошивки")
        digest = hashlib.md5(image).digest()
        await self.command_tx.send(command_firmware_install(version, digest.hex()))
        accepted = await self._wait(2, 5, 30)
        if accepted.firmware_status not in (0, None):
            raise SessionError(
                f"лента отказала в установке, статус {accepted.firmware_status}. "
                "Обычно так бывает, если версия не новее текущей или файл не от этой модели."
            )
        await self.command_tx.send(command_upload_request(TYPE_FIRMWARE, digest, len(image)))
        grant = await self._wait(22, 0, 30)
        if grant.upload is None:
            raise SessionError("лента не открыла загрузку файла")
        if grant.upload.errno != 0:
            raise SessionError(f"лента отклонила загрузку, код {grant.upload.errno}")
        chunk = grant.upload.chunk_size or 2048
        blob = build_upload_blob(image, grant.upload.resume, TYPE_FIRMWARE)
        parts = split_upload_parts(blob, chunk)
        total = len(parts)
        log.info("заливка %s частей, кусок %s байт, продолжение с %s", total, chunk, grant.upload.resume)
        for number, part in enumerate(parts, start=1):
            await self.upload.send(part, timeout=max(20.0, len(part) / 40))
            if on_progress is not None:
                on_progress(number, total)

    async def _wait(self, cmd_type: int, subtype: int, timeout: float) -> Command:
        if self._inbox is None:
            raise SessionError("нет очереди ответов")
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        rest: list[Command] = []
        found: Command | None = None
        for command in self._pending:
            if found is None and command.type == cmd_type and command.subtype == subtype:
                found = command
            else:
                rest.append(command)
        self._pending = rest
        if found is not None:
            return found
        while True:
            remaining = deadline - loop.time()
            if remaining <= 0:
                raise SessionError(f"нет ответа type={cmd_type} subtype={subtype}")
            try:
                payload = await asyncio.wait_for(self._inbox.get(), remaining)
            except asyncio.TimeoutError as exc:
                raise SessionError(f"нет ответа type={cmd_type} subtype={subtype}") from exc
            try:
                command = decode_command(payload)
            except ProtoError as exc:
                log.warning("не разобрал ответ ленты: %s", exc)
                continue
            if command.type == cmd_type and command.subtype == subtype:
                return command
            self._pending.append(command)
