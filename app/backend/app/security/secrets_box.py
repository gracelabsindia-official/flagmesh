"""Symmetric encryption for secrets stored in the database (Fernet: AES-128-CBC + HMAC-SHA256).

The key is derived from FLAGMESH_SECRET_KEY. Without it, storing secrets is refused rather than
falling back to plaintext.
"""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import Settings
from app.core.errors import AppError


class SecretsUnavailable(AppError):
    status_code = 503
    code = "secret_key_missing"


def _fernet(s: Settings) -> Fernet:
    if s.secret_key is None or len(s.secret_key.get_secret_value()) < 32:
        raise SecretsUnavailable(
            "FLAGMESH_SECRET_KEY (32+ characters) must be set on the server to store API keys")
    digest = hashlib.sha256(b"flagmesh-secrets-v1:" + s.secret_key.get_secret_value().encode())
    return Fernet(base64.urlsafe_b64encode(digest.digest()))


def encrypt(s: Settings, value: str) -> str:
    return _fernet(s).encrypt(value.encode()).decode()


def decrypt(s: Settings, token: str) -> str:
    try:
        return _fernet(s).decrypt(token.encode()).decode()
    except InvalidToken as e:
        raise SecretsUnavailable(
            "Stored API key cannot be decrypted; FLAGMESH_SECRET_KEY may have changed. "
            "Save the key again.") from e
