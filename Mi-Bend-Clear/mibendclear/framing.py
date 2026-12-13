"""Кадры Xiaomi BLE v1 поверх GATT.

Короткий пакет: uint16 0, тип, флаг шифрования и тело.
Длинный пакет: стартовый кадр, куски с номером и подтверждения.
Счётчик AES-CCM на командах растёт, на загрузке файла остаётся 0.
"""

from __future__ import annotations

import asyncio
import logging
import struct

from mibendclear.crypto import CryptoBox

log = logging.getLogger(__name__)

ACK_OK = bytes((0, 0, 3, 0))
CHUNK_START_ACK = bytes((0, 0, 1, 1))
CHUNK_END_ACK = bytes((0, 0, 1, 0))


class LinkError(Exception):
    pass


def frame_single(payload: bytes, *, encrypted: bool, index: int | None = None) -> bytes:
    if encrypted:
        if index is None:
            raise LinkError("шифрованному пакету нужен номер")
        return struct.pack("<HBBH", 0, 2, 1, index & 0xFFFF) + payload
    return struct.pack("<HBB", 0, 2, 2) + payload


def frame_chunk_start(count: int, encrypted: bool) -> bytes:
    return struct.pack("<HBBH", 0, 0, 1 if encrypted else 0, count & 0xFFFF)


def frame_chunk(number: int, payload: bytes) -> bytes:
    return struct.pack("<H", number & 0xFFFF) + payload


class V1Link:
    """Одна GATT-характеристика: запись наружу и разбор уведомлений."""

    def __init__(
        self,
        writer,
        box: CryptoBox,
        *,
        encrypted_channel: bool,
        increment_nonce: bool,
        inbox: asyncio.Queue | None = None,
        max_write: int = 244,
        name: str = "link",
    ) -> None:
        self.writer = writer
        self.box = box
        self.encrypted_channel = encrypted_channel
        self.increment_nonce = increment_nonce
        self.inbox = inbox
        self.max_write = max_write
        self.name = name
        self.index = 1
        self._lock = asyncio.Lock()
        self._event = asyncio.Event()
        self._wait_kind: str | None = None
        self._done = False
        self._ack_ok = True
        self._resend: list[int] | None = None
        self._out_body = b""
        self._out_piece = 1
        self._in_count = 0
        self._in_enc = False
        self._in_parts: dict[int, bytes] = {}
        self._decrypt_errors = 0
        self._raw: asyncio.Queue[bytes] = asyncio.Queue()

    def feed(self, data: bytes) -> None:
        self._raw.put_nowait(bytes(data))

    async def run(self) -> None:
        while True:
            await self.handle(await self._raw.get())

    def reset_index(self) -> None:
        self.index = 1

    async def send(self, plaintext: bytes, timeout: float = 20.0) -> None:
        async with self._lock:
            encrypt = bool(self.encrypted_channel and self.box.ready and self.box.keys)
            counter = 0
            payload = plaintext
            if encrypt:
                if self.box.keys is None:
                    raise LinkError("нет ключей сессии")
                counter = self.index if self.increment_nonce else 0
                payload = self.box.keys.seal_to_watch(plaintext, counter)
            if self._needs_chunks(payload):
                body = payload
                if encrypt and self.increment_nonce:
                    body = struct.pack("<H", counter & 0xFFFF) + payload
                    self.index = (self.index + 1) & 0xFFFF
                await self._send_chunked(body, encrypt, timeout)
                return
            if encrypt and self.increment_nonce:
                self.index = (self.index + 1) & 0xFFFF
            frame = frame_single(payload, encrypted=encrypt, index=counter if encrypt else None)
            await self._roundtrip("single", frame, timeout)

    async def handle(self, data: bytes) -> None:
        if len(data) < 3:
            log.debug("%s: короткий кадр %s байт", self.name, len(data))
            return
        chunk = int.from_bytes(data[0:2], "little")
        if chunk != 0:
            await self._on_chunk(chunk, data[2:])
            return
        kind = data[2]
        if kind == 0:
            await self._on_chunk_start(data)
        elif kind == 1:
            self._on_chunk_ack(data)
        elif kind == 2:
            await self._on_message(data)
        elif kind == 3:
            self._on_single_ack(data)
        else:
            log.debug("%s: неизвестный тип кадра %s", self.name, kind)

    def _needs_chunks(self, payload: bytes) -> bool:
        if not self.encrypted_channel:
            return True
        return len(payload) + 6 > self.max_write

    async def _send_chunked(self, body: bytes, encrypt: bool, timeout: float) -> None:
        piece = self.max_write - 2
        if piece < 1:
            raise LinkError(f"{self.name}: MTU слишком мал ({self.max_write})")
        total = (len(body) + piece - 1) // piece
        if total > 0xFFFF:
            raise LinkError(f"{self.name}: слишком много кусков")
        self._out_body = body
        self._out_piece = piece
        await self._roundtrip("start", frame_chunk_start(total, encrypt), timeout)
        # Конец передачи может прийти уже на последнем куске, поэтому ждать его
        # начинаем до отправки кусков, а не после.
        self._arm("end")
        for number in range(1, total + 1):
            start = (number - 1) * piece
            await self.writer(frame_chunk(number, body[start : start + piece]))
        if self._done:
            self._raise_if_bad("end")
            return
        await self._wait(timeout, "end")

    def _frame_for_chunk(self, number: int) -> bytes:
        start = (number - 1) * self._out_piece
        return frame_chunk(number, self._out_body[start : start + self._out_piece])

    async def _roundtrip(self, kind: str, frame: bytes, timeout: float) -> None:
        self._arm(kind)
        await self.writer(frame)
        if self._done:
            self._raise_if_bad(kind)
            return
        await self._wait(timeout, kind)

    async def _wait_only(self, kind: str, timeout: float) -> None:
        self._arm(kind)
        if self._done:
            self._raise_if_bad(kind)
            return
        await self._wait(timeout, kind)

    def _arm(self, kind: str) -> None:
        self._wait_kind = kind
        self._done = False
        self._ack_ok = True
        self._resend = None
        self._event.clear()

    async def _wait(self, timeout: float, kind: str) -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while not self._done:
            if self._resend:
                pending = self._resend
                self._resend = None
                self._event.clear()
                self._wait_kind = "end"
                for number in pending:
                    await self.writer(self._frame_for_chunk(number))
                continue
            remaining = deadline - loop.time()
            if remaining <= 0:
                raise LinkError(f"{self.name}: нет подтверждения ({kind})")
            try:
                await asyncio.wait_for(self._event.wait(), remaining)
            except asyncio.TimeoutError as exc:
                raise LinkError(f"{self.name}: нет подтверждения ({kind})") from exc
            self._event.clear()
        self._raise_if_bad(kind)

    def _raise_if_bad(self, kind: str) -> None:
        if not self._ack_ok:
            raise LinkError(f"{self.name}: часы отклонили пакет ({kind})")

    def _finish(self, ok: bool) -> None:
        self._ack_ok = ok
        self._done = True
        self._wait_kind = None
        self._event.set()

    async def _on_chunk_start(self, data: bytes) -> None:
        if len(data) < 6:
            return
        encrypted = data[3] == 1
        expected = 1 if self.encrypted_channel else 0
        if data[3] != expected:
            log.warning("%s: флаг шифрования %s, ожидался %s", self.name, data[3], expected)
            return
        self._in_enc = encrypted
        self._in_count = int.from_bytes(data[4:6], "little")
        self._in_parts = {}
        await self.writer(CHUNK_START_ACK)

    async def _on_chunk(self, number: int, payload: bytes) -> None:
        if self._in_count <= 0 or number > self._in_count:
            log.debug("%s: лишний кусок %s", self.name, number)
            return
        self._in_parts[number] = payload
        if len(self._in_parts) != self._in_count:
            return
        try:
            body = b"".join(self._in_parts[i] for i in range(1, self._in_count + 1))
        except KeyError:
            log.warning("%s: в наборе кусков есть дырка", self.name)
            return
        encrypted = self._in_enc
        self._in_count = 0
        self._in_parts = {}
        await self.writer(CHUNK_END_ACK)
        plain = self._open(body, encrypted)
        if plain is not None:
            self._publish(plain)

    async def _on_message(self, data: bytes) -> None:
        await self.writer(ACK_OK)
        if len(data) < 4:
            return
        plain = self._open(data[4:], data[3] == 1)
        if plain is not None:
            self._publish(plain)

    def _open(self, body: bytes, encrypted: bool) -> bytes | None:
        if not encrypted:
            return body
        if self.box.keys is None:
            log.warning("%s: шифрованный ответ до ключей", self.name)
            return None
        try:
            return self.box.keys.open_from_watch(body)
        except Exception:
            self._decrypt_errors += 1
            if self._decrypt_errors <= 3:
                log.warning("%s: не расшифровал пакет", self.name)
            return None

    def _publish(self, payload: bytes) -> None:
        if self.inbox is None:
            return
        self.inbox.put_nowait(payload)

    def _on_single_ack(self, data: bytes) -> None:
        if self._wait_kind != "single":
            return
        result = data[3] if len(data) > 3 else 0
        self._finish(result == 0)

    def _on_chunk_ack(self, data: bytes) -> None:
        if len(data) < 4:
            return
        subtype = data[3]
        rest = data[4:]
        if subtype == 1 and self._wait_kind == "start":
            self._finish(True)
            return
        if subtype == 0 and self._wait_kind == "end":
            self._finish(True)
            return
        if subtype == 2:
            self._finish(False)
            return
        if subtype == 5 and self._wait_kind == "end":
            self._resend = [
                int.from_bytes(rest[i : i + 2], "little")
                for i in range(0, len(rest) - 1, 2)
            ]
            self._event.set()
