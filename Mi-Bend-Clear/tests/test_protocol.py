import asyncio
import tempfile
import unittest
import zlib
from pathlib import Path

from mibendclear.crypto import SessionKeys, derive_session, parse_auth_key
from mibendclear.firmware import build_upload_blob, inspect_firmware, split_upload_parts
from mibendclear.proto import (
    command_battery_response,
    command_device_info_response,
    command_firmware_install,
    command_nonce,
    command_upload_request,
    decode_command,
    field_varint,
)
from mibendclear.safety import FlashPlan, assess, blocking


JAVA_KDF = (
    "0c9ceace1c65e136f0388135053272133e15b4bd0912947565743a105a22bc7e"
    "7385bea2be1c9facfad8453cb9bc5153e8423f73f3b57812b58146094fda8cca"
)
JAVA_WATCH_HMAC = "6ae48c4f62c6f2537927f98669f4e58b7868c55913f0e2a06f8c66e321114be0"
JAVA_NONCE_HMAC = "1550351f35e10049e82dbc08f83dd41a18ce8ef56945130a9272d77e52088a8d"


class CryptoTests(unittest.TestCase):
    def test_kdf_matches_java_hmac(self):
        secret = bytes(range(16))
        phone = bytes(range(0x10, 0x20))
        watch = bytes(range(0xA0, 0xB0))
        material = derive_session(secret, phone, watch)
        self.assertEqual(material.hex(), JAVA_KDF)
        keys = SessionKeys.from_nonces(secret, phone, watch)
        self.assertEqual(keys.watch_hmac(phone, watch).hex(), JAVA_WATCH_HMAC)
        self.assertEqual(keys.encrypted_nonces(phone, watch).hex(), JAVA_NONCE_HMAC)

    def test_ccm_roundtrip_changes_with_counter(self):
        keys = SessionKeys.from_nonces(bytes(range(16)), bytes(range(16, 32)), bytes(range(32, 48)))
        plain = b"band-8-active"
        first = keys.seal_to_watch(plain, 1)
        second = keys.seal_to_watch(plain, 2)
        self.assertNotEqual(first, second)
        self.assertEqual(keys.open_from_phone(first, 1), plain)
        self.assertEqual(keys.open_from_watch(keys.seal_to_phone(plain)), plain)

    def test_parse_key_from_config_text(self):
        text = "mac=AA:BB:CC:DD:EE:FF\nkey=0x00112233445566778899aabbccddeeff\n"
        self.assertEqual(parse_auth_key(text), bytes.fromhex("00112233445566778899aabbccddeeff"))
        with self.assertRaises(ValueError):
            parse_auth_key("0011")


class ProtoTests(unittest.TestCase):
    def test_device_info_and_battery(self):
        info = decode_command(command_device_info_response("SN1", "7.1.21", "M2302B1"))
        self.assertEqual(info.device.model, "M2302B1")
        self.assertEqual(info.device.firmware, "7.1.21")
        battery = decode_command(command_battery_response(42, 1))
        self.assertEqual(battery.battery.level, 42)
        self.assertEqual(battery.battery.state, 1)

    def test_nonce_and_install_and_upload(self):
        nonce = decode_command(command_nonce(b"\x01" * 16))
        self.assertEqual(nonce.type, 1)
        self.assertEqual(nonce.subtype, 26)
        self.assertEqual(nonce.phone_nonce, b"\x01" * 16)
        install = decode_command(command_firmware_install("~1.2.3abcd", "ab" * 16))
        self.assertEqual(install.install_version, "~1.2.3abcd")
        self.assertEqual(install.install_md5, "ab" * 16)
        upload = decode_command(command_upload_request(32, b"\x02" * 16, 300))
        self.assertEqual(upload.upload_type, 32)
        self.assertEqual(upload.upload_size, 300)
        dirty = command_nonce(b"\x03" * 16) + field_varint(50, 7)
        self.assertEqual(decode_command(dirty).phone_nonce, b"\x03" * 16)


class FirmwareTests(unittest.TestCase):
    def test_known_header_and_upload_crc(self):
        raw = bytearray(64)
        raw[0:3] = bytes((96, 90, 90))
        raw[4:15] = b"~1.2.3abcd"
        image = inspect_firmware(bytes(raw))
        self.assertTrue(image.recognized_header)
        self.assertEqual(image.version, "~1.2.3abcd")
        blob = build_upload_blob(image.data, 0, 32)
        self.assertEqual(blob[0], 0)
        self.assertEqual(blob[1], 32)
        self.assertEqual(blob[2:18], image.md5)
        self.assertEqual(int.from_bytes(blob[18:22], "little"), len(image.data))
        self.assertEqual(int.from_bytes(blob[-4:], "little"), zlib.crc32(blob[:-4]) & 0xFFFFFFFF)
        parts = split_upload_parts(blob, 32)
        self.assertGreater(len(parts), 1)
        self.assertEqual(int.from_bytes(parts[0][:2], "little"), len(parts))
        self.assertEqual(int.from_bytes(parts[0][2:4], "little"), 1)

    def test_watchface_and_zip_markers(self):
        face = inspect_firmware(b"\x5a\xa5" + b"\x00" * 8)
        self.assertTrue(face.is_watchface)
        archive = inspect_firmware(b"PK\x03\x04" + b"\x00" * 8)
        self.assertTrue(archive.is_zip)


class SafetyTests(unittest.TestCase):
    def _plan(self, **kwargs):
        image = inspect_firmware(kwargs.pop("data"))
        return FlashPlan(
            reported_model=kwargs.pop("model", "M2302B1"),
            current_firmware=kwargs.pop("current", "7.1.21"),
            battery_level=kwargs.pop("battery", 80),
            image=image,
            version=image.version or "",
        )

    def test_blocks_watchface_and_low_battery(self):
        raw = bytearray(80 * 1024)
        raw[0:3] = bytes((96, 90, 90))
        raw[4:15] = b"~9.9.9abcd"
        low = self._plan(data=bytes(raw), battery=10)
        self.assertTrue(any(item.code == "battery" for item in blocking(assess(low))))
        self.assertEqual(blocking(assess(low, allow_low_battery=True)), [])
        fine = self._plan(data=bytes(raw), battery=80)
        self.assertEqual(blocking(assess(fine)), [])
        face = self._plan(data=b"\x5a\xa5" + b"\x00" * 20, model="M2302B1")
        # version empty is also blocking
        codes = {item.code for item in blocking(assess(face))}
        self.assertIn("watchface", codes)


class CliTests(unittest.TestCase):
    def test_check_rejects_watchface_without_bluetooth(self):
        from mibendclear.cli import main

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "face.bin"
            path.write_bytes(b"\x5a\xa5" + b"\x00" * 16)
            self.assertEqual(main(["-v", "check", "--firmware", str(path)]), 2)


class FramingSessionTests(unittest.TestCase):
    def test_chunked_plaintext_and_encrypted(self):
        from mibendclear.crypto import CryptoBox
        from mibendclear.framing import V1Link

        box = CryptoBox()
        seen: list[bytes] = []

        class Sink:
            def __init__(self):
                self.link = None
                self.asm_count = 0
                self.asm_enc = False
                self.parts = {}

            async def write(self, data: bytes):
                if len(data) >= 3 and int.from_bytes(data[:2], "little") == 0 and data[2] == 0:
                    self.asm_enc = data[3] == 1
                    self.asm_count = int.from_bytes(data[4:6], "little")
                    self.parts = {}
                    await self.link.handle(bytes((0, 0, 1, 1)))
                    return
                number = int.from_bytes(data[:2], "little")
                if number:
                    self.parts[number] = data[2:]
                    if len(self.parts) == self.asm_count:
                        body = b"".join(self.parts[i] for i in range(1, self.asm_count + 1))
                        if self.asm_enc:
                            index = int.from_bytes(body[:2], "little")
                            body = box.keys.open_from_phone(body[2:], index)
                        seen.append(body)
                        await self.link.handle(bytes((0, 0, 1, 0)))
                    return
                if data[2] == 2:
                    payload = data[4:]
                    if data[3] == 1:
                        index = int.from_bytes(data[4:6], "little")
                        payload = box.keys.open_from_phone(data[6:], index)
                    seen.append(payload)
                    await self.link.handle(bytes((0, 0, 3, 0)))

        sink = Sink()
        link = V1Link(
            sink.write, box, encrypted_channel=True, increment_nonce=True,
            max_write=30, name="test",
        )
        sink.link = link
        payload = b"A" * 80

        async def go():
            await link.send(payload)
            box.keys = SessionKeys.from_nonces(bytes(range(16)), bytes(range(16, 32)), bytes(range(32, 48)))
            box.ready = True
            await link.send(payload)

        asyncio.run(go())
        self.assertEqual(seen, [payload, payload])

    def test_full_ota_against_simulator(self):
        from mibendclear.crypto import CryptoBox
        from mibendclear.framing import V1Link
        from mibendclear.session import BandSession
        from tests.watchsim import Watch

        auth = bytes(range(16))
        image = bytes(range(256)) * 2
        box = CryptoBox()
        inbox = asyncio.Queue()
        watch = Watch(auth)

        async def go():
            cmd_tx = V1Link(watch.on_cmd, box, encrypted_channel=True, increment_nonce=True, inbox=inbox, name="tx")
            cmd_rx = V1Link(watch.on_rx, box, encrypted_channel=True, increment_nonce=True, inbox=inbox, name="rx")
            upload = V1Link(watch.on_up, box, encrypted_channel=True, increment_nonce=False, inbox=None, name="up")
            watch.cmd_tx = cmd_tx
            watch.cmd_rx = cmd_rx
            watch.upload = upload
            session = BandSession(cmd_tx, cmd_rx, upload, box)
            await session.authenticate(auth, phone_nonce=bytes(range(16)), phone_name="MiBendClear", region="RU")
            info = await session.read_device_info()
            battery = await session.read_battery()
            self.assertEqual(info.model, "M2302B1")
            self.assertEqual(info.firmware, "7.1.21")
            self.assertEqual(battery.level, 80)
            self.assertEqual(watch.phone_name, "MiBendClear")
            progress = []
            await session.install_firmware(image, "9.9.9", on_progress=lambda done, total: progress.append((done, total)))
            self.assertEqual(watch.received, image)
            self.assertEqual(watch.install_version, "9.9.9")
            self.assertEqual(progress[-1][0], progress[-1][1])

        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
