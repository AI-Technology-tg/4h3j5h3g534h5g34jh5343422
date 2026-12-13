"""Поиск ленты и GATT-сессия через Bleak. Самой ленты здесь нет: только транспорт."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from mibendclear.crypto import CryptoBox
from mibendclear.framing import V1Link
from mibendclear.session import BandSession, SessionError

log = logging.getLogger(__name__)

SERVICE = "0000fe95-0000-1000-8000-00805f9b34fb"
CHAR_READ = "00000051-0000-1000-8000-00805f9b34fb"
CHAR_WRITE = "00000052-0000-1000-8000-00805f9b34fb"
CHAR_ACTIVITY = "00000053-0000-1000-8000-00805f9b34fb"
CHAR_UPLOAD = "00000055-0000-1000-8000-00805f9b34fb"


@dataclass
class FoundDevice:
    address: str
    name: str
    rssi: int | None
    uuids: tuple[str, ...]

    @property
    def likely_band(self) -> bool:
        blob = self.name.lower()
        if any(piece in blob for piece in ("band", "xiaomi", "redmi", "mi smart")):
            return True
        return any("fe95" in item.lower() for item in self.uuids)


def _import_bleak():
    try:
        import bleak
    except ImportError as exc:
        raise SessionError("не установлен пакет bleak. В папке проекта: pip install -r requirements.txt") from exc
    return bleak


async def scan(timeout: float = 8.0) -> list[FoundDevice]:
    bleak = _import_bleak()
    try:
        found = await bleak.BleakScanner.discover(timeout=timeout, return_adv=True)
    except Exception as exc:
        raise SessionError(f"Bluetooth недоступен: {exc}") from exc
    rows: list[FoundDevice] = []
    pairs = found.values() if isinstance(found, dict) else [(item, None) for item in found]
    for device, adv in pairs:
        name = device.name or ""
        uuids: list[str] = []
        rssi = None
        if adv is not None:
            uuids = [str(item) for item in (getattr(adv, "service_uuids", None) or [])]
            rssi = getattr(adv, "rssi", None)
            if not name:
                name = getattr(adv, "local_name", None) or ""
        rows.append(FoundDevice(device.address, name, rssi, tuple(uuids)))
    rows.sort(key=lambda item: (not item.likely_band, item.name or item.address))
    return rows


class Connection:
    def __init__(self, client, session: BandSession, tasks: list[asyncio.Task]) -> None:
        self.client = client
        self.session = session
        self._tasks = tasks

    async def close(self) -> None:
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        try:
            if self.client.is_connected:
                await self.client.disconnect()
        except Exception as exc:
            log.info("обрыв сессии: %s", exc)


def _notifier(loop: asyncio.AbstractEventLoop, link: V1Link):
    def on_notify(_sender, data: bytearray) -> None:
        blob = bytes(data)
        loop.call_soon_threadsafe(link.feed, blob)

    return on_notify


async def connect(address: str) -> Connection:
    bleak = _import_bleak()
    client = bleak.BleakClient(address, timeout=30.0)
    try:
        await client.connect()
    except Exception as exc:
        raise SessionError(
            f"не подключился к {address}: {exc}. "
            "Если лента с iPhone, один раз спарьте её в bluetoothctl: pair и trust."
        ) from exc
    try:
        return await _open_channels(client)
    except SessionError:
        await _drop(client)
        raise
    except Exception as exc:
        await _drop(client)
        raise SessionError(f"не удалось открыть канал ленты: {exc}") from exc


async def _drop(client) -> None:
    try:
        if client.is_connected:
            await client.disconnect()
    except Exception as exc:
        log.info("обрыв сессии: %s", exc)


async def _open_channels(client) -> Connection:
    try:
        await client.exchange_mtu(512)
    except Exception:
        log.info("адаптер не сменил MTU, остаётся %s", getattr(client, "mtu_size", "?"))

    services = client.services
    if services is None and hasattr(client, "get_services"):
        services = await client.get_services()
    if services is None:
        raise SessionError("лента не отдала список сервисов Bluetooth")
    missing = [item for item in (CHAR_READ, CHAR_WRITE, CHAR_UPLOAD) if services.get_characteristic(item) is None]
    if missing:
        seen = sorted({str(service.uuid) for service in services})
        raise SessionError(
            f"это не protobuf-лента Xiaomi (нет сервиса {SERVICE}). "
            f"Нет {', '.join(missing)}. Сервисы: {', '.join(seen) or 'пусто'}"
        )

    max_write = max(20, int(getattr(client, "mtu_size", 23)) - 3)
    box = CryptoBox()
    inbox: asyncio.Queue = asyncio.Queue()

    def writer_for(uuid: str):
        char = services.get_characteristic(uuid)
        response = "write" in (char.properties or [])

        async def write(data: bytes) -> None:
            await client.write_gatt_char(char, data, response=response)

        return char, write

    read_char, read_write = writer_for(CHAR_READ)
    write_char, write_write = writer_for(CHAR_WRITE)
    upload_char, upload_write = writer_for(CHAR_UPLOAD)
    activity_char = services.get_characteristic(CHAR_ACTIVITY)

    command_tx = V1Link(
        write_write, box, encrypted_channel=True, increment_nonce=True,
        inbox=inbox, max_write=max_write, name="cmd-tx",
    )
    command_rx = V1Link(
        read_write, box, encrypted_channel=True, increment_nonce=True,
        inbox=inbox, max_write=max_write, name="cmd-rx",
    )
    upload = V1Link(
        upload_write, box, encrypted_channel=True, increment_nonce=False,
        inbox=None, max_write=max_write, name="upload",
    )
    links = [command_tx, command_rx, upload]
    activity = None
    if activity_char is not None:
        _activity_char, activity_write = writer_for(CHAR_ACTIVITY)
        activity = V1Link(
            activity_write, box, encrypted_channel=True, increment_nonce=True,
            inbox=None, max_write=max_write, name="activity",
        )
        links.append(activity)

    loop = asyncio.get_running_loop()
    await client.start_notify(read_char, _notifier(loop, command_rx))
    await client.start_notify(write_char, _notifier(loop, command_tx))
    await client.start_notify(upload_char, _notifier(loop, upload))
    if activity is not None and activity_char is not None:
        await client.start_notify(activity_char, _notifier(loop, activity))

    tasks = [asyncio.create_task(link.run()) for link in links]
    log.info("MTU %s, запись до %s байт", getattr(client, "mtu_size", "?"), max_write)
    return Connection(client, BandSession(command_tx, command_rx, upload, box), tasks)
