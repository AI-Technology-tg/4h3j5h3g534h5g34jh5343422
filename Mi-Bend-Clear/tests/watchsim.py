"""Ответчик, который говорит тем же кадром, что телефон отправляет ленте."""

from __future__ import annotations

import struct
import zlib

from mibendclear.crypto import SessionKeys
from mibendclear.framing import ACK_OK, CHUNK_END_ACK, CHUNK_START_ACK
from mibendclear.proto import (
    command_auth_ok,
    command_battery_response,
    command_device_info_response,
    command_firmware_status,
    command_upload_ack,
    command_watch_nonce,
    decode_command,
    field_map,
)


class _Asm:
    def __init__(self, increment: bool) -> None:
        self.increment = increment
        self.count = 0
        self.enc = False
        self.parts: dict[int, bytes] = {}


class Watch:
    def __init__(self, auth_key: bytes) -> None:
        self.auth_key = auth_key
        self.watch_nonce = bytes(range(0xA0, 0xB0))
        self.keys: SessionKeys | None = None
        self.ready = False
        self.model = "M2302B1"
        self.firmware = "7.1.21"
        self.serial = "ACTIVE123"
        self.battery = 80
        self.chunk_size = 64
        self.install_version: str | None = None
        self.install_md5: str | None = None
        self.received: bytes | None = None
        self.phone_name: str | None = None
        self.cmd_tx = None
        self.cmd_rx = None
        self.upload = None
        self._cmd = _Asm(True)
        self._up = _Asm(False)
        self._file_parts: dict[int, bytes] = {}
        self._file_total = 0
        self.messages: list[bytes] = []

    async def on_cmd(self, data: bytes) -> None:
        await self._ingest(data, self._cmd, self.cmd_tx, command=True)

    async def on_up(self, data: bytes) -> None:
        await self._ingest(data, self._up, self.upload, command=False)

    async def on_rx(self, _data: bytes) -> None:
        return

    async def _ingest(self, data: bytes, asm: _Asm, link, command: bool) -> None:
        if len(data) < 3 or link is None:
            return
        number = int.from_bytes(data[:2], "little")
        if number:
            asm.parts[number] = data[2:]
            if asm.count and len(asm.parts) == asm.count:
                body = b"".join(asm.parts[i] for i in range(1, asm.count + 1))
                asm.parts = {}
                asm.count = 0
                plain = self._open_body(body, asm)
                await link.handle(CHUNK_END_ACK)
                await self._dispatch(plain, command)
            return
        kind = data[2]
        if kind == 0:
            if len(data) < 6:
                return
            asm.enc = data[3] == 1
            asm.count = int.from_bytes(data[4:6], "little")
            asm.parts = {}
            await link.handle(CHUNK_START_ACK)
            return
        if kind == 2:
            plain = self._open_single(data)
            await link.handle(ACK_OK)
            await self._dispatch(plain, command)

    def _open_single(self, data: bytes) -> bytes:
        if data[3] == 1:
            index = int.from_bytes(data[4:6], "little")
            if self.keys is None:
                raise RuntimeError("шифрованный пакет до ключей")
            return self.keys.open_from_phone(data[6:], index)
        return data[4:]

    def _open_body(self, body: bytes, asm: _Asm) -> bytes:
        if not asm.enc:
            return body
        if self.keys is None:
            raise RuntimeError("шифрованный пакет до ключей")
        if asm.increment:
            index = int.from_bytes(body[:2], "little")
            return self.keys.open_from_phone(body[2:], index)
        return self.keys.open_from_phone(body, 0)

    async def _dispatch(self, plain: bytes, command: bool) -> None:
        self.messages.append(plain)
        if not command:
            self._take_part(plain)
            return
        cmd = decode_command(plain)
        if cmd.type == 1 and cmd.subtype == 26:
            if not cmd.phone_nonce:
                raise RuntimeError("нет nonce телефона")
            self.keys = SessionKeys.from_nonces(self.auth_key, cmd.phone_nonce, self.watch_nonce)
            digest = self.keys.watch_hmac(cmd.phone_nonce, self.watch_nonce)
            await self._reply(command_watch_nonce(self.watch_nonce, digest), encrypt=False)
            return
        if cmd.type == 1 and cmd.subtype == 27:
            self._remember_phone(plain)
            await self._reply(command_auth_ok(), encrypt=False)
            self.ready = True
            return
        if cmd.type == 2 and cmd.subtype == 2:
            await self._reply(
                command_device_info_response(self.serial, self.firmware, self.model),
                encrypt=True,
            )
            return
        if cmd.type == 2 and cmd.subtype == 1:
            await self._reply(command_battery_response(self.battery), encrypt=True)
            return
        if cmd.type == 2 and cmd.subtype == 5:
            self.install_version = cmd.install_version
            self.install_md5 = cmd.install_md5
            await self._reply(command_firmware_status(0), encrypt=True)
            return
        if cmd.type == 22 and cmd.subtype == 0:
            if not cmd.upload_md5:
                raise RuntimeError("нет md5 в запросе загрузки")
            await self._reply(
                command_upload_ack(cmd.upload_md5, resume=0, chunk_size=self.chunk_size, errno=0),
                encrypt=True,
            )

    async def _reply(self, payload: bytes, encrypt: bool) -> None:
        if self.cmd_rx is None:
            return
        if encrypt:
            if self.keys is None:
                raise RuntimeError("нет ключей для ответа")
            frame = struct.pack("<HBB", 0, 2, 1) + self.keys.seal_to_phone(payload)
        else:
            frame = struct.pack("<HBB", 0, 2, 2) + payload
        await self.cmd_rx.handle(frame)

    def _remember_phone(self, payload: bytes) -> None:
        account = field_map(payload).get(3)
        if account is None or account[0] != 2:
            return
        confirm = field_map(account[1]).get(32)
        if confirm is None or confirm[0] != 2 or self.keys is None:
            return
        info = field_map(confirm[1]).get(2)
        if info is None or info[0] != 2:
            return
        opened = self.keys.open_from_phone(info[1], 0)
        name = field_map(opened).get(3)
        if name is not None and name[0] == 2:
            self.phone_name = name[1].decode("utf-8")

    def _take_part(self, packet: bytes) -> None:
        total = int.from_bytes(packet[0:2], "little")
        number = int.from_bytes(packet[2:4], "little")
        self._file_total = total
        self._file_parts[number] = packet[4:]
        if len(self._file_parts) != total:
            return
        blob = b"".join(self._file_parts[i] for i in range(1, total + 1))
        crc = int.from_bytes(blob[-4:], "little")
        if (zlib.crc32(blob[:-4]) & 0xFFFFFFFF) != crc:
            raise RuntimeError("crc загрузки не сошёлся")
        size = int.from_bytes(blob[18:22], "little")
        self.received = blob[22:-4]
        if len(self.received) != size:
            raise RuntimeError("длина файла в заголовке не совпала")
