"""Opaque API tokens. Only a SHA-256 hash is stored; the plaintext is shown once at creation."""

import hashlib
import secrets

TOKEN_PREFIX = "fm_"  # noqa: S105 - public prefix, not a secret


def generate_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def display_prefix(token: str) -> str:
    return token[:10]
