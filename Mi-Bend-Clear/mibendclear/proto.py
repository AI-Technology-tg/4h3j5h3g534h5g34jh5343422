"""Минимальный protobuf только для команд, без которых OTA не начинается.

Номера полей — протокол Xiaomi protobuf (Band 8 и Band 8 Active), не полный
слепок всех сервисов часов.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass


class ProtoError(Exception):
    pass


def encode_varint(value: int) -> bytes:
    if value < 0:
        raise ProtoError(f"отрицательный varint: {value}")
    out = bytearray()
    while True:
        piece = value & 0x7F
        value >>= 7
        if value:
            out.append(piece | 0x80)
        else:
            out.append(piece)
            return bytes(out)


def _read_varint(data: bytes, pos: int) -> tuple[int, int]:
    value = 0
    shift = 0
    while True:
        if pos >= len(data):
            raise ProtoError("оборванный varint")
        byte = data[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, pos
        shift += 7
        if shift > 70:
            raise ProtoError("слишком длинный varint")


def encode_key(field: int, wire: int) -> bytes:
    return encode_varint((field << 3) | wire)


def field_varint(field: int, value: int) -> bytes:
    return encode_key(field, 0) + encode_varint(value)


def field_bytes(field: int, payload: bytes) -> bytes:
    return encode_key(field, 2) + encode_varint(len(payload)) + payload


def field_string(field: int, text: str) -> bytes:
    return field_bytes(field, text.encode("utf-8"))


def field_float(field: int, value: float) -> bytes:
    return encode_key(field, 5) + struct.pack("<f", value)


def iter_fields(data: bytes):
    pos = 0
    while pos < len(data):
        key, pos = _read_varint(data, pos)
        field, wire = key >> 3, key & 7
        if wire == 0:
            value, pos = _read_varint(data, pos)
        elif wire == 2:
            length, pos = _read_varint(data, pos)
            end = pos + length
            if end > len(data):
                raise ProtoError("оборванное length-delimited поле")
            value = data[pos:end]
            pos = end
        elif wire == 5:
            end = pos + 4
            if end > len(data):
                raise ProtoError("оборванный fixed32")
            value = data[pos:end]
            pos = end
        elif wire == 1:
            end = pos + 8
            if end > len(data):
                raise ProtoError("оборванный fixed64")
            value = data[pos:end]
            pos = end
        else:
            raise ProtoError(f"неизвестный wire type {wire}")
        yield field, wire, value


def field_map(data: bytes) -> dict[int, tuple[int, object]]:
    found: dict[int, tuple[int, object]] = {}
    for field, wire, value in iter_fields(data):
        found[field] = (wire, value)
    return found


def _submsg(fields: dict[int, tuple[int, object]], number: int) -> dict[int, tuple[int, object]] | None:
    item = fields.get(number)
    if item is None:
        return None
    wire, value = item
    if wire != 2 or not isinstance(value, (bytes, bytearray)):
        raise ProtoError(f"поле {number} не сообщение")
    return field_map(bytes(value))


def _varint(fields: dict[int, tuple[int, object]] | None, number: int) -> int | None:
    if fields is None or number not in fields:
        return None
    wire, value = fields[number]
    if wire != 0 or not isinstance(value, int):
        raise ProtoError(f"поле {number} не varint")
    return value


def _raw(fields: dict[int, tuple[int, object]] | None, number: int) -> bytes | None:
    if fields is None or number not in fields:
        return None
    wire, value = fields[number]
    if wire != 2 or not isinstance(value, (bytes, bytearray)):
        raise ProtoError(f"поле {number} не bytes")
    return bytes(value)


def _text(fields: dict[int, tuple[int, object]] | None, number: int) -> str | None:
    raw = _raw(fields, number)
    if raw is None:
        return None
    return raw.decode("utf-8", errors="replace")


@dataclass(frozen=True)
class DeviceInfo:
    serial: str
    firmware: str
    model: str


@dataclass(frozen=True)
class Battery:
    level: int | None
    state: int | None


@dataclass(frozen=True)
class UploadAck:
    errno: int
    resume: int
    chunk_size: int | None
    md5: bytes | None


@dataclass(frozen=True)
class Command:
    type: int
    subtype: int | None
    status: int | None
    watch_nonce: bytes | None = None
    watch_hmac: bytes | None = None
    auth_status: int | None = None
    device: DeviceInfo | None = None
    battery: Battery | None = None
    firmware_status: int | None = None
    upload: UploadAck | None = None
    phone_nonce: bytes | None = None
    install_version: str | None = None
    install_md5: str | None = None
    upload_type: int | None = None
    upload_md5: bytes | None = None
    upload_size: int | None = None


def command_nonce(phone_nonce: bytes) -> bytes:
    app_verify = field_bytes(1, phone_nonce)
    account = field_bytes(30, app_verify)
    return field_varint(1, 1) + field_varint(2, 26) + field_bytes(3, account)


def command_auth_confirm(encrypted_nonces: bytes, encrypted_device_info: bytes) -> bytes:
    app_confirm = field_bytes(1, encrypted_nonces) + field_bytes(2, encrypted_device_info)
    account = field_bytes(32, app_confirm)
    return field_varint(1, 1) + field_varint(2, 27) + field_bytes(3, account)


def companion_device(phone_name: str, region: str, api_level: float) -> bytes:
    region = region.strip().upper()
    if len(region) != 2 or not region.isalpha():
        raise ValueError("регион — две буквы, например RU")
    return (
        field_varint(1, 0)
        + field_float(2, api_level)
        + field_string(3, phone_name)
        + field_varint(4, 224)
        + field_string(5, region)
    )


def command_device_info() -> bytes:
    return field_varint(1, 2) + field_varint(2, 2)


def command_battery() -> bytes:
    return field_varint(1, 2) + field_varint(2, 1)


def command_firmware_install(version: str, md5_hex: str) -> bytes:
    request = (
        field_varint(1, 0)
        + field_varint(2, 0)
        + field_string(3, version)
        + field_string(4, md5_hex)
    )
    system = field_bytes(16, request)
    return field_varint(1, 2) + field_varint(2, 5) + field_bytes(4, system)


def command_upload_request(file_type: int, md5: bytes, size: int) -> bytes:
    if len(md5) != 16:
        raise ValueError("md5 прошивки должен быть 16 байт")
    request = field_varint(1, file_type) + field_bytes(2, md5) + field_varint(3, size)
    data_upload = field_bytes(1, request)
    return field_varint(1, 22) + field_varint(2, 0) + field_bytes(24, data_upload)


def decode_command(payload: bytes) -> Command:
    fields = field_map(payload)
    cmd_type = _varint(fields, 1)
    if cmd_type is None:
        raise ProtoError("в команде нет type")
    subtype = _varint(fields, 2)
    status = _varint(fields, 100)
    auth = _submsg(fields, 3)
    system = _submsg(fields, 4)
    data_upload = _submsg(fields, 24)

    watch_nonce = None
    watch_hmac = None
    phone_nonce = None
    auth_status = _varint(auth, 8) if auth else None
    if auth is not None:
        device_verify = _submsg(auth, 31)
        if device_verify is not None:
            watch_nonce = _raw(device_verify, 1)
            watch_hmac = _raw(device_verify, 2)
        app_verify = _submsg(auth, 30)
        if app_verify is not None:
            phone_nonce = _raw(app_verify, 1)

    device = None
    battery = None
    firmware_status = None
    install_version = None
    install_md5 = None
    if system is not None:
        info = _submsg(system, 3)
        if info is not None:
            device = DeviceInfo(
                serial=_text(info, 1) or "",
                firmware=_text(info, 2) or "",
                model=_text(info, 4) or "",
            )
        power = _submsg(system, 2)
        if power is not None:
            cell = _submsg(power, 1)
            if cell is not None:
                battery = Battery(level=_varint(cell, 1), state=_varint(cell, 2))
        install = _submsg(system, 17)
        if install is not None:
            firmware_status = _varint(install, 1)
        request = _submsg(system, 16)
        if request is not None:
            install_version = _text(request, 3)
            install_md5 = _text(request, 4)

    upload = None
    upload_type = None
    upload_md5 = None
    upload_size = None
    if data_upload is not None:
        request = _submsg(data_upload, 1)
        if request is not None:
            upload_type = _varint(request, 1)
            upload_md5 = _raw(request, 2)
            upload_size = _varint(request, 3)
        ack = _submsg(data_upload, 2)
        if ack is not None:
            errno = _varint(ack, 2)
            upload = UploadAck(
                errno=0 if errno is None else errno,
                resume=_varint(ack, 4) or 0,
                chunk_size=_varint(ack, 5),
                md5=_raw(ack, 1),
            )

    return Command(
        type=cmd_type,
        subtype=subtype,
        status=status,
        watch_nonce=watch_nonce,
        watch_hmac=watch_hmac,
        auth_status=auth_status,
        device=device,
        battery=battery,
        firmware_status=firmware_status,
        upload=upload,
        phone_nonce=phone_nonce,
        install_version=install_version,
        install_md5=install_md5,
        upload_type=upload_type,
        upload_md5=upload_md5,
        upload_size=upload_size,
    )


def command_watch_nonce(nonce: bytes, digest: bytes) -> bytes:
    verify = field_bytes(1, nonce) + field_bytes(2, digest)
    account = field_bytes(31, verify)
    return field_varint(1, 1) + field_varint(2, 26) + field_bytes(3, account)


def command_auth_ok() -> bytes:
    return field_varint(1, 1) + field_varint(2, 27)


def command_device_info_response(serial: str, firmware: str, model: str) -> bytes:
    info = field_string(1, serial) + field_string(2, firmware) + field_string(4, model)
    system = field_bytes(3, info)
    return field_varint(1, 2) + field_varint(2, 2) + field_bytes(4, system)


def command_battery_response(level: int, state: int = 0) -> bytes:
    cell = field_varint(1, level) + field_varint(2, state)
    power = field_bytes(1, cell)
    system = field_bytes(2, power)
    return field_varint(1, 2) + field_varint(2, 1) + field_bytes(4, system)


def command_firmware_status(status: int = 0) -> bytes:
    system = field_bytes(17, field_varint(1, status))
    return field_varint(1, 2) + field_varint(2, 5) + field_bytes(4, system)


def command_upload_ack(md5: bytes, resume: int = 0, chunk_size: int = 2048, errno: int = 0) -> bytes:
    ack = (
        field_bytes(1, md5)
        + field_varint(2, errno)
        + field_varint(4, resume)
        + field_varint(5, chunk_size)
    )
    return field_varint(1, 22) + field_varint(2, 0) + field_bytes(24, field_bytes(2, ack))
