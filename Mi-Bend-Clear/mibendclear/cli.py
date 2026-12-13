"""Команды: scan, info, check, flash."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import logging
import sys
from pathlib import Path

from mibendclear import __version__
from mibendclear.ble import FoundDevice, connect, scan
from mibendclear.crypto import parse_auth_key
from mibendclear.firmware import inspect_firmware
from mibendclear.safety import FlashPlan, assess, blocking
from mibendclear.session import SessionError

log = logging.getLogger("mibendclear")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="mibendclear",
        description="Прошивка своей Xiaomi Smart Band 8 Active по Bluetooth. Чужой ключ и чужая лента не подходят.",
    )
    parser.add_argument("--version", action="version", version=f"mibendclear {__version__}")
    parser.add_argument("-v", "--verbose", action="store_true", help="подробный журнал")
    sub = parser.add_subparsers(dest="command", required=True)

    scan_cmd = sub.add_parser("scan", help="найти ленту рядом")
    scan_cmd.add_argument("--timeout", type=float, default=8.0)

    check_cmd = sub.add_parser("check", help="посмотреть файл прошивки, не включая Bluetooth")
    _add_firmware_args(check_cmd)

    info_cmd = sub.add_parser("info", help="модель, версия и заряд")
    _add_link_args(info_cmd)

    flash_cmd = sub.add_parser("flash", help="записать прошивку")
    _add_link_args(flash_cmd)
    _add_firmware_args(flash_cmd)
    flash_cmd.add_argument("--yes", action="store_true", help="действительно записать. Без этого флага только проверка")
    flash_cmd.add_argument("--dry-run", action="store_true", help="войти в ленту и показать план, ничего не записывая")
    flash_cmd.add_argument("--expect-model", default="M2302B1", help="модель Band 8 Active")
    flash_cmd.add_argument("--min-battery", type=int, default=30)
    flash_cmd.add_argument("--allow-model-mismatch", action="store_true")
    flash_cmd.add_argument("--allow-low-battery", action="store_true")
    flash_cmd.add_argument("--allow-same-version", action="store_true")
    flash_cmd.add_argument("--allow-unknown-firmware", action="store_true")
    flash_cmd.add_argument("--allow-small-firmware", action="store_true")

    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s",
    )
    try:
        if args.command == "check":
            return _check(args)
        return asyncio.run(_run(args))
    except (SessionError, ValueError, OSError) as exc:
        print(f"ошибка: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("прервано. Если запись уже шла, не выключайте ленту, пока она сама не перезагрузится.", file=sys.stderr)
        return 130


def _add_link_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--mac", help="адрес ленты, AA:BB:CC:DD:EE:FF")
    parser.add_argument("--key", help="ключ 16 байт hex. Лучше файл: ключ остаётся в истории оболочки")
    parser.add_argument("--key-file", type=Path, help="файл с ключом, одна строка hex или key=...")
    parser.add_argument("--config", type=Path, help="файл mac= и key=")
    parser.add_argument("--region", default="RU")
    parser.add_argument("--phone-name", default="MiBendClear")


def _add_firmware_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--firmware", type=Path, required=True, help="оригинальный файл прошивки Band 8 Active")
    parser.add_argument("--fw-version", help="строка версии, если её нет в заголовке файла")


async def _run(args: argparse.Namespace) -> int:
    if args.command == "scan":
        return await _scan(args)
    if args.command == "info":
        return await _info(args)
    if args.command == "flash":
        return await _flash(args)
    raise SessionError(f"неизвестная команда {args.command}")


async def _scan(args: argparse.Namespace) -> int:
    rows = await scan(args.timeout)
    if not rows:
        print("рядом никого нет. Разбудите ленту и подержите её рядом с адаптером.")
        return 1
    bands = [row for row in rows if row.likely_band]
    shown = bands or rows
    if not bands:
        print("Похожих на Xiaomi нет. Ниже всё, что ответило по Bluetooth.")
    for row in shown:
        _print_device(row)
    return 0


def _print_device(row: FoundDevice) -> None:
    mark = "лента" if row.likely_band else "устройство"
    rssi = f"{row.rssi} dBm" if row.rssi is not None else "rssi ?"
    name = row.name or "(без имени)"
    print(f"{mark}\t{row.address}\t{name}\t{rssi}")


async def _info(args: argparse.Namespace) -> int:
    mac, key = _credentials(args)
    print(f"ключ { _fingerprint(key) }, лента {mac}")
    link = await connect(mac)
    try:
        await link.session.authenticate(key, phone_name=args.phone_name, region=args.region)
        info = await link.session.read_device_info()
        battery = await link.session.read_battery()
    finally:
        await link.close()
    level = "неизвестен" if battery.level is None else f"{battery.level}%"
    print(f"модель: {info.model or 'пусто'}")
    print(f"прошивка: {info.firmware or 'пусто'}")
    print(f"серийный: {info.serial or 'пусто'}")
    print(f"заряд: {level}")
    return 0


def _check(args: argparse.Namespace) -> int:
    image = _load_image(args)
    _print_image(image)
    if image.is_watchface:
        print("это циферблат, не прошивка.")
        return 2
    if image.is_zip:
        print("это архив. Нужен сам образ, который начинается с заголовка прошивки.")
        return 2
    if not image.recognized_header and not image.version:
        print("заголовок не узнан и нет --fw-version. На ленту такой файл лучше не отправлять.")
        return 2
    return 0


async def _flash(args: argparse.Namespace) -> int:
    image = _load_image(args)
    _print_image(image)
    if image.is_watchface or image.is_zip:
        print("файл не является прошивкой, Bluetooth не открываю.")
        return 2
    mac, key = _credentials(args)
    print(f"ключ {_fingerprint(key)}, лента {mac}")
    link = await connect(mac)
    try:
        await link.session.authenticate(key, phone_name=args.phone_name, region=args.region)
        info = await link.session.read_device_info()
        battery = await link.session.read_battery()
        version = image.version or ""
        plan = FlashPlan(
            reported_model=info.model,
            current_firmware=info.firmware,
            battery_level=battery.level,
            image=image,
            version=version,
        )
        issues = assess(
            plan,
            expected_model=args.expect_model,
            min_battery=args.min_battery,
            allow_model_mismatch=args.allow_model_mismatch,
            allow_low_battery=args.allow_low_battery,
            allow_same_version=args.allow_same_version,
            allow_unknown_firmware=args.allow_unknown_firmware,
            allow_small_firmware=args.allow_small_firmware,
        )
        print(f"на ленте: модель {info.model or 'пусто'}, прошивка {info.firmware or 'пусто'}, заряд {battery.level}")
        print(f"в файле: версия {version or 'нет'}, {len(image.data)} байт, md5 {image.md5_hex}")
        stopped = blocking(issues)
        for item in issues:
            prefix = "стоп" if item in stopped else "замечание"
            print(f"{prefix}: {item.message}")
        if stopped:
            print("запись не начата.")
            return 2
        if args.dry_run or not args.yes:
            print("запись не начата. Чтобы записать этот файл в эту ленту, повторите команду с --yes.")
            return 0

        def progress(done: int, total: int) -> None:
            percent = int(done * 100 / total) if total else 100
            print(f"залито {done}/{total} ({percent}%)", flush=True)

        await link.session.install_firmware(image.data, version, on_progress=progress)
    finally:
        await link.close()
    print("байты приняты. Лента может погаснуть и несколько минут ставить прошивку. Не уносите её далеко и не сажайте батарею.")
    return 0


def _load_image(args: argparse.Namespace):
    path = args.firmware
    if not path.is_file():
        raise OSError(f"нет файла {path}")
    return inspect_firmware(path.read_bytes(), args.fw_version)


def _print_image(image) -> None:
    kind = "узнан заголовок" if image.recognized_header else "заголовок не из известного шаблона"
    print(f"файл: {len(image.data)} байт, md5 {image.md5_hex}, {kind}")
    if image.version:
        print(f"версия для команды установки: {image.version}")


def _credentials(args: argparse.Namespace) -> tuple[str, bytes]:
    mac = args.mac
    key_text = args.key
    if args.config:
        file_mac, file_key = _read_config(args.config)
        mac = mac or file_mac
        key_text = key_text or file_key
    if args.key_file:
        key_text = args.key_file.read_text(encoding="utf-8")
    if not mac:
        raise ValueError("нужен --mac или mac= в --config")
    if not key_text:
        raise ValueError("нужен --key-file, --key или key= в --config")
    return _normalize_mac(mac), parse_auth_key(key_text)


def _read_config(path: Path) -> tuple[str | None, str | None]:
    mac = None
    key = None
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip().lower()
        value = value.strip()
        if name == "mac":
            mac = value
        elif name in {"key", "authkey", "auth_key", "encrypt_key"}:
            key = value
    return mac, key


def _normalize_mac(value: str) -> str:
    compact = "".join(ch for ch in value if ch in "0123456789abcdefABCDEF")
    if len(compact) != 12:
        raise ValueError("MAC должен быть вида AA:BB:CC:DD:EE:FF")
    pairs = [compact[i : i + 2].upper() for i in range(0, 12, 2)]
    return ":".join(pairs)


def _fingerprint(key: bytes) -> str:
    return hashlib.sha256(key).hexdigest()[:8]
