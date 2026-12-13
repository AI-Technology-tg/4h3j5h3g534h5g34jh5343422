"""Ключи сессии Xiaomi protobuf (Mi Band 8 / Band 8 Active).

Схема как у часов этого поколения: HMAC-SHA256 с меткой ``miwear-auth``,
затем AES-CCM с тегом 4 байта. Наружу уходит ключ владельца только как
вход: здесь он не хранится и не печатается.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import struct
from dataclasses import dataclass

from cryptography.hazmat.primitives.ciphers.aead import AESCCM

_INFO = b"miwear-auth"
_TAG_LEN = 4


class AuthRejected(Exception):
    """Часы прислали HMAC, который не сходится с ключом."""


def parse_auth_key(text: str) -> bytes:
    """16 байт из hex: допускаются 0x, пробелы и переводы строк."""
    raw = text.strip()
    if not raw:
        raise ValueError("пустой ключ")
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" in line:
            name, value = line.split("=", 1)
            if name.strip().lower() not in {"key", "authkey", "auth_key", "encrypt_key"}:
                continue
            raw = value.strip()
            break
        raw = line
        break
    if raw.lower().startswith("0x"):
        raw = raw[2:]
    hex_digits = "".join(ch for ch in raw if ch in "0123456789abcdefABCDEF")
    if len(hex_digits) != 32:
        raise ValueError("ключ авторизации должен быть ровно 16 байт (32 hex-символа)")
    return bytes.fromhex(hex_digits)


def _hmac_sha256(key: bytes, data: bytes) -> bytes:
    return hmac.new(key, data, hashlib.sha256).digest()


def derive_session(auth_key: bytes, phone_nonce: bytes, watch_nonce: bytes) -> bytes:
    """64 байта: dec_key, enc_key, dec_nonce, enc_nonce и хвост."""
    if len(auth_key) != 16 or len(phone_nonce) != 16 or len(watch_nonce) != 16:
        raise ValueError("ключ и оба nonce должны быть по 16 байт")
    prk = _hmac_sha256(phone_nonce + watch_nonce, auth_key)
    out = b""
    block = b""
    counter = 1
    while len(out) < 64:
        block = _hmac_sha256(prk, block + _INFO + bytes([counter]))
        out += block
        counter += 1
    return out[:64]


def _ccm_nonce(prefix: bytes, counter: int) -> bytes:
    return prefix + struct.pack("<II", 0, counter)


@dataclass
class SessionKeys:
    decryption_key: bytes
    encryption_key: bytes
    decryption_nonce: bytes
    encryption_nonce: bytes

    @classmethod
    def from_nonces(cls, auth_key: bytes, phone_nonce: bytes, watch_nonce: bytes) -> "SessionKeys":
        material = derive_session(auth_key, phone_nonce, watch_nonce)
        decryption_key = material[0:16]
        encryption_key = material[16:32]
        decryption_nonce = material[32:36]
        encryption_nonce = material[36:40]
        return cls(decryption_key, encryption_key, decryption_nonce, encryption_nonce)

    def watch_hmac(self, phone_nonce: bytes, watch_nonce: bytes) -> bytes:
        return _hmac_sha256(self.decryption_key, watch_nonce + phone_nonce)

    def confirm_watch(self, phone_nonce: bytes, watch_nonce: bytes, watch_hmac: bytes) -> None:
        expected = _hmac_sha256(self.decryption_key, watch_nonce + phone_nonce)
        if not hmac.compare_digest(expected, watch_hmac):
            raise AuthRejected("HMAC часов не совпал с ключом авторизации")

    def encrypted_nonces(self, phone_nonce: bytes, watch_nonce: bytes) -> bytes:
        return _hmac_sha256(self.encryption_key, phone_nonce + watch_nonce)

    def seal_to_watch(self, plaintext: bytes, counter: int) -> bytes:
        nonce = _ccm_nonce(self.encryption_nonce, counter)
        return AESCCM(self.encryption_key, tag_length=_TAG_LEN).encrypt(nonce, plaintext, None)

    def open_from_watch(self, ciphertext: bytes) -> bytes:
        nonce = _ccm_nonce(self.decryption_nonce, 0)
        return AESCCM(self.decryption_key, tag_length=_TAG_LEN).decrypt(nonce, ciphertext, None)

    def open_from_phone(self, ciphertext: bytes, counter: int) -> bytes:
        """Разбор пакета телефона. Нужен симулятору часов в тестах."""
        nonce = _ccm_nonce(self.encryption_nonce, counter)
        return AESCCM(self.encryption_key, tag_length=_TAG_LEN).decrypt(nonce, ciphertext, None)

    def seal_to_phone(self, plaintext: bytes) -> bytes:
        """Ответ часов. Счётчик в этой стороне всегда 0."""
        nonce = _ccm_nonce(self.decryption_nonce, 0)
        return AESCCM(self.decryption_key, tag_length=_TAG_LEN).encrypt(nonce, plaintext, None)


def random_nonce() -> bytes:
    return os.urandom(16)


@dataclass
class CryptoBox:
    """Общее состояние шифрования для всех GATT-характеристик."""

    keys: SessionKeys | None = None
    ready: bool = False
