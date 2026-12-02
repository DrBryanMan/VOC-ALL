import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Deque, Dict, Optional

from fastapi import Header, HTTPException

from backend.app.config import settings

_LOGIN_LOCK = threading.Lock()
_LOGIN_FAILURES: Dict[str, Deque[float]] = defaultdict(deque)
_LOGIN_MAX_FAILURES = 10
_LOGIN_WINDOW_SECONDS = 300


def validate_image_bytes(contents: bytes, ext: str) -> bool:
    """
    Validates magic bytes of an uploaded image file against its extension.
    Rejects malformed, empty, or disguised malicious files.
    """
    if len(contents) < 12:
        return False
    ext = ext.lower()
    if ext in (".jpg", ".jpeg"):
        return contents.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return contents.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return contents[:4] == b"RIFF" and contents[8:12] == b"WEBP"
    if ext == ".avif":
        return b"ftyp" in contents[4:12]
    return False


def resolve_safe_path(base_dir: Path, *parts: str) -> Path:
    """Resolves a target path under base_dir and prevents directory traversal."""
    base_resolved = base_dir.resolve()
    target = base_dir
    for part in parts:
        clean = str(part or "").strip().lstrip("/\\")
        if not clean:
            continue
        if ".." in Path(clean).parts:
            raise ValueError("Неприпустимий шлях до файлу")
        target = target / clean
    target_resolved = target.resolve()
    if not target_resolved.is_relative_to(base_resolved):
        raise ValueError("Шлях виходить за межі дозволеної директорії")
    return target_resolved


def is_admin_configured() -> bool:
    """Returns True only when both admin password and signing secret are configured."""
    return bool(settings.ADMIN_PASSWORD and settings.ADMIN_TOKEN_SECRET)


def _password_fingerprint() -> str:
    return hashlib.sha256(settings.ADMIN_PASSWORD.encode("utf-8")).hexdigest()[:16]


def generate_admin_token() -> str:
    """Generates an expiring, HMAC-SHA256 signed admin session token."""
    if not is_admin_configured():
        raise HTTPException(
            status_code=503,
            detail="Адміністративний доступ не налаштовано на сервері",
        )
    issued_ts = int(time.time())
    nonce = secrets.token_hex(8)
    payload = f"{issued_ts}.{nonce}.{_password_fingerprint()}"
    sig = hmac.new(
        key=settings.ADMIN_TOKEN_SECRET.encode("utf-8"),
        msg=payload.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()
    return f"{payload}.{sig}"


def verify_admin_token(token: Optional[str]) -> bool:
    """Verifies token signature, password fingerprint, and expiration."""
    if not token or not is_admin_configured():
        return False
    parts = token.split(".")
    if len(parts) != 4:
        return False
    issued_str, nonce, fp, sig = parts
    if not issued_str.isdigit() or not nonce:
        return False

    payload = f"{issued_str}.{nonce}.{fp}"
    expected_sig = hmac.new(
        key=settings.ADMIN_TOKEN_SECRET.encode("utf-8"),
        msg=payload.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return False
    if not hmac.compare_digest(fp, _password_fingerprint()):
        return False

    now = int(time.time())
    issued_ts = int(issued_str)
    if issued_ts > now + 60 or (now - issued_ts) > settings.ADMIN_TOKEN_TTL_SECONDS:
        return False
    return True


def check_login_rate_limit(client_ip: str) -> None:
    """Raises 429 if client IP exceeded failed login attempts within window."""
    now = time.monotonic()
    with _LOGIN_LOCK:
        dq = _LOGIN_FAILURES[client_ip]
        while dq and now - dq[0] > _LOGIN_WINDOW_SECONDS:
            dq.popleft()
        if len(dq) >= _LOGIN_MAX_FAILURES:
            raise HTTPException(
                status_code=429,
                detail="Забагато невдалих спроб входу. Спробуйте пізніше.",
            )


def record_login_failure(client_ip: str) -> None:
    now = time.monotonic()
    with _LOGIN_LOCK:
        dq = _LOGIN_FAILURES[client_ip]
        while dq and now - dq[0] > _LOGIN_WINDOW_SECONDS:
            dq.popleft()
        dq.append(now)


def clear_login_failures(client_ip: str) -> None:
    with _LOGIN_LOCK:
        _LOGIN_FAILURES.pop(client_ip, None)


def require_admin(x_admin_token: Optional[str] = Header(None, alias="X-Admin-Token")):
    """Dependency that ensures request has valid admin credentials."""
    if not is_admin_configured():
        raise HTTPException(
            status_code=503,
            detail="Адміністративний доступ не налаштовано на сервері",
        )
    if not verify_admin_token(x_admin_token):
        raise HTTPException(
            status_code=401,
            detail="Помилка авторизації: недійсний або відсутній токен адміністратора",
        )
    return True

