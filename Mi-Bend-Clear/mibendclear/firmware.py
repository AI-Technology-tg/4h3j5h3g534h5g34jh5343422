"""Разбор файла прошивки перед тем, как вообще открывать Bluetooth."""

from __future__ import annotations

import hashlib
import re
import zlib
from dataclasses import dataclass

TYPE_FIRMWARE = 32

# Заголовок, который Gadgetbridge узнаёт у прошивок Xiaomi protobuf (проверялся на Band 8 Pro).
_HEADER = bytes((96, 90, 90))
_TILDE = 126


@dataclass(frozen=True)
class FirmwareImage:
    data: bytes
    version: str | None
    recognized_header: bool
    md5: bytes

    @property
    def md5_hex(self) -> str:
        return self.md5.hex()

    @property
    def is_watchface(self) -> bool:
        return len(self.data) >= 2 and self.data[0] == 0x5A and self.data[1] == 0xA5

    @property
    def is_zip(self) -> bool:
        return self.data.startswith(b"PK\x03\x04")


def inspect_firmware(data: bytes, version_override: str | None = None) -> FirmwareImage:
    if not data:
        raise ValueError("файл прошивки пустой")
    recognized = False
    version = None
    if len(data) >= 15 and data[0:3] == _HEADER and data[4] == _TILDE:
        recognized = True
        version = data[4:15].decode("utf-8", errors="replace").rstrip("\x00")
    if version_override:
        version = version_override.strip()
        if not version:
            raise ValueError("пустая версия в --version")
    return FirmwareImage(
        data=data,
        version=version,
        recognized_header=recognized,
        md5=hashlib.md5(data).digest(),
    )


def build_upload_blob(image: bytes, resume: int = 0, file_type: int = TYPE_FIRMWARE) -> bytes:
    """Тело загрузки: 00 | type | md5 | size | байты | crc32.

    CRC считается по всему буферу до самого CRC, как в протоколе загрузки.
    """
    if resume < 0 or resume > len(image):
        raise ValueError(f"resume {resume} вне файла ({len(image)} байт)")
    md5 = hashlib.md5(image).digest()
    body = bytearray()
    body.append(0)
    body.append(file_type & 0xFF)
    body += md5
    body += len(image).to_bytes(4, "little")
    body += image[resume:]
    crc = zlib.crc32(body) & 0xFFFFFFFF
    body += crc.to_bytes(4, "little")
    return bytes(body)


def split_upload_parts(blob: bytes, chunk_size: int) -> list[bytes]:
    if chunk_size < 8:
        raise ValueError(f"часы прислали слишком маленький chunk {chunk_size}")
    part_size = chunk_size - 4
    total = (len(blob) + part_size - 1) // part_size
    if total > 0xFFFF:
        raise ValueError("файл не помещается в счётчик частей протокола")
    parts: list[bytes] = []
    for index in range(total):
        piece = blob[index * part_size : (index + 1) * part_size]
        parts.append(total.to_bytes(2, "little") + (index + 1).to_bytes(2, "little") + piece)
    return parts


_VERSION_OK = re.compile(r"^[\x20-\x7e]{1,32}$")


def version_looks_printable(version: str) -> bool:
    return bool(_VERSION_OK.match(version))
