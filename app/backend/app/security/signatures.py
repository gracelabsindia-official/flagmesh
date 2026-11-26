"""HMAC verification for the generic signed webhook.

Signature = HMAC-SHA256(secret, f"{timestamp}.{raw_body}") sent as
`X-FlagMesh-Signature: sha256=<hex>` with `X-FlagMesh-Timestamp: <unix seconds>`.
Binding the timestamp into the MAC and enforcing a tolerance window prevents replay.
"""

import hashlib
import hmac
import time


def sign(secret: str, timestamp: int, body: bytes) -> str:
    message = f"{timestamp}.".encode() + body
    digest = hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify(
    secret: str,
    body: bytes,
    signature_header: str | None,
    timestamp_header: str | None,
    tolerance_seconds: int,
    now: float | None = None,
) -> bool:
    if not signature_header or not timestamp_header:
        return False
    try:
        timestamp = int(timestamp_header)
    except ValueError:
        return False
    current = time.time() if now is None else now
    if abs(current - timestamp) > tolerance_seconds:
        return False
    expected = sign(secret, timestamp, body)
    return hmac.compare_digest(expected, signature_header)


def bearer_matches(secret: str, authorization_header: str | None) -> bool:
    if not authorization_header or not authorization_header.startswith("Bearer "):
        return False
    return hmac.compare_digest(authorization_header.removeprefix("Bearer "), secret)
