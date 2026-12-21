import base64
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

COOKIE_NAME = "hozelock_session"
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
ADMIN_TTL = 30 * 60
LOCK_WINDOW = 5 * 60
MAX_FAILURES = 5

router = APIRouter()

_failures: dict[str, list[float]] = {}
_locked_until: dict[str, float] = {}


class PasswordBody(BaseModel):
    password: str


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${key.hex()}"


def verify_password(password: str, password_hash: str) -> bool:
    algo, n, r, p, salt_hex, key_hex = password_hash.strip().split("$")
    if algo != "scrypt":
        return False
    salt = bytes.fromhex(salt_hex)
    expected = bytes.fromhex(key_hex)
    candidate = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=int(n), r=int(r), p=int(p), dklen=len(expected)
    )
    return hmac.compare_digest(candidate, expected)


def main() -> None:
    password = sys.stdin.buffer.readline().decode("utf-8").rstrip("\r\n")
    print(hash_password(password))


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _encode_session(payload: dict) -> str:
    body = _b64(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        os.environ["SESSION_SECRET"].encode("utf-8"), body.encode("ascii"), hashlib.sha256
    ).hexdigest()
    return body + "." + sig


def _decode_session(token: str) -> Optional[dict]:
    body, _, sig = token.partition(".")
    expected = hmac.new(
        os.environ["SESSION_SECRET"].encode("utf-8"), body.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    return json.loads(_unb64(body))


def _read(request: Request) -> Optional[dict]:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    return _decode_session(token)


def _session_view(payload: Optional[dict]) -> dict:
    if payload is None:
        return {"access": False, "admin": False, "admin_until": None}
    until = payload.get("admin_until")
    if until is not None and until <= time.time():
        until = None
    return {"access": True, "admin": until is not None, "admin_until": until}


def _set_session_cookie(response: Response, payload: dict) -> None:
    response.set_cookie(
        COOKIE_NAME, _encode_session(payload), httponly=True, samesite="lax", path="/"
    )


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _check_locked(ip: str) -> None:
    until = _locked_until.get(ip, 0)
    if until > time.time():
        raise HTTPException(status_code=429, detail="尝试次数过多，请稍后再试")
    if until:
        _locked_until.pop(ip, None)


def _record_failure(ip: str) -> None:
    now = time.time()
    attempts = [t for t in _failures.get(ip, []) if now - t < LOCK_WINDOW]
    attempts.append(now)
    if len(attempts) >= MAX_FAILURES:
        _locked_until[ip] = now + LOCK_WINDOW
        attempts = []
    _failures[ip] = attempts


def _clear_failures(ip: str) -> None:
    _failures.pop(ip, None)
    _locked_until.pop(ip, None)


def _check_password(request: Request, password: str, env_name: str) -> None:
    ip = _client_ip(request)
    _check_locked(ip)
    if not verify_password(password, os.environ[env_name]):
        _record_failure(ip)
        raise HTTPException(status_code=401, detail="密码错误")
    _clear_failures(ip)


def require_access(request: Request) -> dict:
    payload = _read(request)
    if payload is None:
        raise HTTPException(status_code=401, detail="请先登录")
    return payload


def require_admin(request: Request) -> dict:
    payload = require_access(request)
    until = payload.get("admin_until")
    if until is None or until <= time.time():
        raise HTTPException(status_code=403, detail="需要管理员密码")
    return payload


@router.get("/api/session")
def session(request: Request) -> dict:
    return _session_view(_read(request))


@router.post("/api/login")
def login(body: PasswordBody, request: Request, response: Response) -> dict:
    _check_password(request, body.password, "ACCESS_PASSWORD_HASH")
    payload = {"admin_until": None}
    _set_session_cookie(response, payload)
    return _session_view(payload)


@router.post("/api/admin/unlock")
def unlock(
    body: PasswordBody,
    request: Request,
    response: Response,
    current: dict = Depends(require_access),
) -> dict:
    _check_password(request, body.password, "ADMIN_PASSWORD_HASH")
    payload = {"admin_until": int(time.time()) + ADMIN_TTL}
    _set_session_cookie(response, payload)
    return _session_view(payload)


@router.post("/api/admin/lock")
def lock(response: Response, current: dict = Depends(require_access)) -> dict:
    payload = {"admin_until": None}
    _set_session_cookie(response, payload)
    return _session_view(payload)


@router.post("/api/logout")
def logout(response: Response, current: dict = Depends(require_access)) -> dict:
    response.delete_cookie(COOKIE_NAME, path="/", httponly=True, samesite="lax")
    return _session_view(None)


if __name__ == "__main__":
    main()
