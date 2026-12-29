"""Authentication: stdlib PBKDF2 password hashing + HMAC-signed tokens.

No extra dependencies. Tokens are compact signed payloads
(base64url(json).base64url(hmac-sha256)) with expiry — JWT-style, verified
server-side on every protected endpoint. Roles: "citizen" and "admin".
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from . import models
from .config import ADMIN_PASSWORD, ADMIN_USERNAME, AUTH_SECRET, TOKEN_TTL_HOURS
from .db import get_db

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?[0-9][0-9\s-]{7,14}$")


def normalise_identifier(raw: str) -> str:
    return (raw or "").strip().lower().replace(" ", "")


def valid_identifier(identifier: str) -> bool:
    return bool(EMAIL_RE.match(identifier) or PHONE_RE.match(identifier))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return f"pbkdf2_sha256$200000${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _algo, rounds, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(rounds))
        return hmac.compare_digest(digest.hex(), digest_hex)
    except Exception:
        return False


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def create_token(user: "models.User") -> str:
    payload = {"sub": user.id, "role": user.role,
               "exp": int(time.time()) + TOKEN_TTL_HOURS * 3600}
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64(hmac.new(AUTH_SECRET.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def decode_token(token: str) -> dict | None:
    try:
        body, sig = token.split(".", 1)
        expected = _b64(hmac.new(AUTH_SECRET.encode(), body.encode(),
                                 hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def ensure_admin(db: Session) -> None:
    """Bootstrap/sync the authority account from environment variables.

    ADMIN_USERNAME / ADMIN_PASSWORD come from the environment (see
    .env.example). The built-in demo default exists only so Rommiee can
    test locally — it MUST be changed before any real deployment.
    """
    username = normalise_identifier(ADMIN_USERNAME) or "admin"
    admin = db.query(models.User).filter(models.User.identifier == username).first()
    if admin is None:
        db.add(models.User(name="Authority Admin", identifier=username,
                           password_hash=hash_password(ADMIN_PASSWORD), role="admin"))
    else:
        admin.role = "admin"
        # Keep the env-configured password authoritative so changing
        # ADMIN_PASSWORD and restarting actually rotates the login.
        if not verify_password(ADMIN_PASSWORD, admin.password_hash):
            admin.password_hash = hash_password(ADMIN_PASSWORD)
    db.commit()


def _user_from_header(db: Session, authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    payload = decode_token(authorization[7:].strip())
    if not payload:
        return None
    user = db.get(models.User, int(payload.get("sub", 0)))
    if user is None or user.role != payload.get("role"):
        return None
    return user


def optional_user(authorization: str | None = Header(None),
                  db: Session = Depends(get_db)):
    """Logged-in user if a valid token was sent, else None (guest browsing)."""
    return _user_from_header(db, authorization)


def require_user(authorization: str | None = Header(None),
                 db: Session = Depends(get_db)):
    user = _user_from_header(db, authorization)
    if user is None:
        raise HTTPException(401, "Please log in to continue.")
    return user


def require_admin(user=Depends(require_user)):
    if user.role != "admin":
        raise HTTPException(403, "Authority access only.")
    return user
