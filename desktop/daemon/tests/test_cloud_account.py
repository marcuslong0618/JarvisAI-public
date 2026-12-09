"""Integration tests for desktop daemon cloud account, Fernet token storage, silent refresh, and chat routing."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.container import DesktopApp
from app.main import create_app


class FakeCloudServer:
    """In-memory mock of JarvisAI Cloud HTTP endpoints for httpx.MockTransport."""

    def __init__(self) -> None:
        self.balance = 100.0
        self.used = 0.0
        self.access_token = "test-access-token-v1"
        self.refresh_token = "test-refresh-token-v1"
        self.force_401_once = False
        self.force_402 = False
        self.refresh_calls = 0
        self.email = "user@example.com"
        self.deleted = False
        self.sync_seq = 0
        self.sync_records = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        method = request.method
        body = {}
        if request.content:
            try:
                body = json.loads(request.content.decode("utf-8"))
            except Exception:
                body = {}

        if path == "/healthz":
            return httpx.Response(200, json={"status": "ok"})

        if path == "/v1/models":
            return httpx.Response(
                200,
                json={
                    "object": "list",
                    "data": [
                        {
                            "id": "jarvis-fast",
                            "display_name": "Jarvis Fast",
                            "tier": "fast",
                            "credits_per_1k_input": 1.0,
                            "credits_per_1k_output": 1.0,
                            "description": "Fast model",
                        }
                    ],
                },
            )

        if path == "/v1/auth/send-otp":
            return httpx.Response(
                200,
                json={"sent": True, "email": body.get("email"), "dev_code": "123456"},
            )

        if path == "/v1/auth/register":
            self.email = body.get("email", self.email)
            self.balance = 100.0
            return httpx.Response(
                201,
                json={
                    "access_token": self.access_token,
                    "refresh_token": self.refresh_token,
                    "expires_in": 7200,
                    "bonus_granted": True,
                    "bonus_credits": 100.0,
                    "message": "欢迎加入！已到账 100 免费积分",
                    "user": {
                        "user_id": "u-1",
                        "email": self.email,
                        "nickname": "Tester",
                        "balance_credits": self.balance,
                        "total_used_credits": 0.0,
                        "signup_bonus_claimed": True,
                    },
                },
            )

        if path == "/v1/auth/login":
            return httpx.Response(
                200,
                json={
                    "access_token": self.access_token,
                    "refresh_token": self.refresh_token,
                    "expires_in": 7200,
                    "user": {
                        "user_id": "u-1",
                        "email": self.email,
                        "nickname": "Tester",
                        "balance_credits": self.balance,
                        "total_used_credits": self.used,
                        "signup_bonus_claimed": True,
                    },
                },
            )

        if path == "/v1/auth/refresh":
            self.refresh_calls += 1
            self.access_token = f"test-access-token-v{self.refresh_calls + 1}"
            self.refresh_token = f"test-refresh-token-v{self.refresh_calls + 1}"
            return httpx.Response(
                200,
                json={
                    "access_token": self.access_token,
                    "refresh_token": self.refresh_token,
                    "expires_in": 7200,
                    "user": {
                        "user_id": "u-1",
                        "email": self.email,
                        "nickname": "Tester",
                        "balance_credits": self.balance,
                        "total_used_credits": self.used,
                        "signup_bonus_claimed": True,
                    },
                },
            )

        if path == "/v1/auth/logout":
            return httpx.Response(200, json={"logged_out": True})

        # Authenticated endpoints
        auth_hdr = request.headers.get("authorization") or ""
        if self.force_401_once:
            self.force_401_once = False
            return httpx.Response(401, json={"error": {"code": "invalid_token", "message": "expired"}})
        if auth_hdr != f"Bearer {self.access_token}":
            return httpx.Response(401, json={"error": {"code": "invalid_token", "message": "bad token"}})

        if path == "/v1/auth/account" and method == "DELETE":
            self.deleted = True
            return httpx.Response(200, json={"deleted": True, "email": self.email})

        if path == "/v1/me/quota":
            return httpx.Response(
                200,
                json={
                    "user_id": "u-1",
                    "email": self.email,
                    "nickname": "Tester",
                    "balance_credits": self.balance,
                    "total_used_credits": self.used,
                    "signup_bonus_claimed": True,
                },
            )

        if path == "/v1/me/ledger":
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "l-1",
                            "delta_credits": 100.0,
                            "balance_after": self.balance,
                            "kind": "signup_bonus",
                            "kind_label": "新手礼",
                            "model_id": "",
                            "note": "新用户注册免费额度",
                            "created_at": "2026-12-09T00:00:00Z",
                        }
                    ],
                    "total": 1,
                    "limit": 30,
                    "offset": 0,
                },
            )

        if path == "/v1/me/redeem":
            self.balance += 50.0
            return httpx.Response(
                200,
                json={"redeemed_credits": 50.0, "balance_credits": self.balance, "code": body.get("code")},
            )

        if path == "/v1/sync/push":
            self.sync_seq += 1
            self.sync_records = [
                {
                    "record_key": r.get("record_key"),
                    "payload": r.get("payload"),
                    "seq": self.sync_seq,
                    "deleted": False,
                    "updated_at": "2026-12-09T00:00:00Z",
                }
                for r in body.get("records", [])
            ]
            return httpx.Response(200, json={"namespace": "preferences", "applied": 1, "latest_seq": self.sync_seq})

        if path == "/v1/sync/pull":
            return httpx.Response(
                200,
                json={"namespace": "preferences", "records": self.sync_records, "latest_seq": self.sync_seq},
            )

        if path == "/v1/chat/completions":
            if self.force_402 or self.balance <= 0:
                return httpx.Response(
                    402,
                    json={
                        "error": {
                            "code": "insufficient_credits",
                            "message": "当前积分不足，请充值兑换码或切换为本地自带 API Key",
                        }
                    },
                )
            self.balance = round(self.balance - 1.5, 4)
            self.used = round(self.used + 1.5, 4)
            sse = (
                'data: {"choices":[{"index":0,"delta":{"content":"你好，"}}]}\n\n'
                'data: {"choices":[{"index":0,"delta":{"content":"这是云端回复。"}}]}\n\n'
                'data: [DONE]\n\n'
            ).encode("utf-8")
            return httpx.Response(200, content=sse, headers={"content-type": "text/event-stream"})

        return httpx.Response(404, json={"error": {"code": "not_found", "message": "not found"}})


@pytest.fixture()
def cloud_desktop(home: Path):
    store = ConfigStore(home)
    fake = FakeCloudServer()
    transport = httpx.MockTransport(fake.handler)
    desktop = DesktopApp(store, cloud_transport=transport)
    app = create_app(store, desktop=desktop)
    headers = {"Authorization": f"Bearer {store.config.api_token}"}
    with TestClient(app) as client:
        yield client, headers, store, fake


def test_cloud_register_encrypts_tokens_and_status(cloud_desktop):
    client, headers, store, fake = cloud_desktop

    st0 = client.get("/api/v1/cloud/status", headers=headers)
    assert st0.status_code == 200
    assert st0.json()["logged_in"] is False
    assert st0.json()["connected"] is True

    cfg = client.put(
        "/api/v1/cloud/config",
        headers=headers,
        json={"cloud_base_url": "http://127.0.0.1:8787/"},
    )
    assert cfg.status_code == 200
    assert cfg.json()["cloud_base_url"] == "http://127.0.0.1:8787"

    otp = client.post(
        "/api/v1/cloud/send-otp",
        headers=headers,
        json={"email": "pc@example.com", "purpose": "register"},
    )
    assert otp.status_code == 200
    assert otp.json()["dev_code"] == "123456"

    reg = client.post(
        "/api/v1/cloud/register",
        headers=headers,
        json={
            "email": "pc@example.com",
            "otp_code": "123456",
            "password": "test-pc-password",
            "nickname": "PCUser",
        },
    )
    assert reg.status_code == 200
    assert reg.json()["bonus_granted"] is True
    assert reg.json()["status"]["balance_credits"] == 100.0

    # Verify Fernet encryption on disk: no plaintext tokens stored!
    session_file = store.home / "cloud_session.json"
    assert session_file.is_file()
    raw_text = session_file.read_text(encoding="utf-8")
    assert fake.access_token not in raw_text
    assert fake.refresh_token not in raw_text
    saved = json.loads(raw_text)
    assert saved["access_token_enc"].startswith("enc:v1:")
    assert saved["refresh_token_enc"].startswith("enc:v1:")


def test_cloud_silent_refresh_redeem_sync_and_chat_routing(cloud_desktop):
    client, headers, _, fake = cloud_desktop
    client.post(
        "/api/v1/cloud/register",
        headers=headers,
        json={"email": "pc@example.com", "otp_code": "123456", "password": "test-pc-password"},
    )

    # Trigger 401 once -> silent refresh should recover automatically
    fake.force_401_once = True
    quota = client.get("/api/v1/cloud/quota", headers=headers)
    assert quota.status_code == 200
    assert fake.refresh_calls == 1
    assert quota.json()["balance_credits"] == 100.0

    # Redeem CDK
    red = client.post("/api/v1/cloud/redeem", headers=headers, json={"code": "JVS-TEST-1"})
    assert red.status_code == 200
    assert red.json()["balance_credits"] == 150.0

    # Sync
    sync = client.post(
        "/api/v1/cloud/sync/now",
        headers=headers,
        json={"preferences": {"theme": "dark"}},
    )
    assert sync.status_code == 200
    assert sync.json()["synced"] is True

    # Models
    models = client.get("/api/v1/cloud/models", headers=headers)
    assert models.status_code == 200
    assert models.json()["models"][0]["id"] == "jarvis-fast"

    # Chat via cloud:jarvis-fast
    with client.stream(
        "POST",
        "/api/v1/chat/send",
        headers=headers,
        json={"message": "你好", "model_id": "cloud:jarvis-fast"},
    ) as resp:
        assert resp.status_code == 200
        text = "".join(resp.iter_text())
        assert "这是云端回复。" in text
        assert "148.5" in text  # refreshed balance in done payload

    # Insufficient credits (402) surfaces insufficient_credits error code cleanly
    fake.force_402 = True
    with client.stream(
        "POST",
        "/api/v1/chat/send",
        headers=headers,
        json={"message": "再来一次", "model_id": "cloud:jarvis-fast"},
    ) as resp:
        assert resp.status_code == 200
        text = "".join(resp.iter_text())
        assert "insufficient_credits" in text


def test_cloud_logout_and_delete_account(cloud_desktop):
    client, headers, _, fake = cloud_desktop
    client.post(
        "/api/v1/cloud/register",
        headers=headers,
        json={"email": "pc@example.com", "otp_code": "123456", "password": "test-pc-password"},
    )

    out = client.post("/api/v1/cloud/logout", headers=headers)
    assert out.status_code == 200
    assert client.get("/api/v1/cloud/status", headers=headers).json()["logged_in"] is False

    # Login again and delete account
    login = client.post(
        "/api/v1/cloud/login",
        headers=headers,
        json={"email": "pc@example.com", "password": "test-pc-password"},
    )
    assert login.status_code == 200
    assert login.json()["logged_in"] is True

    dele = client.request(
        "DELETE",
        "/api/v1/cloud/account",
        headers=headers,
        json={"password": "test-pc-password"},
    )
    assert dele.status_code == 200
    assert fake.deleted is True
    assert client.get("/api/v1/cloud/status", headers=headers).json()["logged_in"] is False
