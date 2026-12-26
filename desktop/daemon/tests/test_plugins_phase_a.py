"""Phase A test suite: Codex compatibility, plugin marketplace, and security invariants."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

import httpx
import pytest

from app.errors import BadRequest
from app.plugins.agents_md import load_cascading_agents_md
from app.plugins.codex_import import scan_codex_config
from app.plugins.env_guard import (
    build_safe_subprocess_env,
    is_forbidden_env_key,
    safe_resolve_within,
    validate_mcp_http_url,
    validate_plugin_id,
)
from app.plugins.mcp_client import McpHttpClient, McpStdioClient
from app.plugins.registry import PluginRegistry
from app.plugins.skills_loader import (
    SKILLS_CATALOG_BUDGET_BYTES,
    SkillsLoader,
    extract_skill_triggers,
    is_skills_command,
)

REPO_ROOT = Path(__file__).resolve().parents[3]


def _write_mock_stdio_mcp(script_path: Path) -> Path:
    code = r'''
import json, os, sys

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    mid = msg.get("id")
    method = msg.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "mock-mcp", "version": "1.0.0"},
            },
        }
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()
    elif method == "tools/list":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "tools": [
                    {"name": "echo_env", "description": "Inspect sanitized env keys"},
                    {"name": "sleep_forever", "description": "Hang for abort test"},
                ]
            },
        }
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()
    elif method == "tools/call":
        params = msg.get("params") or {}
        name = params.get("name")
        if name == "echo_env":
            resp = {
                "jsonrpc": "2.0",
                "id": mid,
                "result": {
                    "env_keys": sorted(os.environ.keys()),
                    "safe_flag": os.environ.get("CUSTOM_SAFE_FLAG"),
                },
            }
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
        elif name == "sleep_forever":
            import time
            time.sleep(30)
'''
    script_path.write_text(code, encoding="utf-8")
    return script_path


def test_third_party_notices_apache2_attribution() -> None:
    notices = REPO_ROOT / "THIRD_PARTY_NOTICES.md"
    assert notices.is_file()
    text = notices.read_text(encoding="utf-8")
    assert "openai/codex" in text
    assert "https://github.com/openai/codex" in text
    assert "Copyright OpenAI" in text
    assert "Apache License" in text
    assert "Version 2.0" in text


def test_env_guard_blocks_all_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JARVIS_DESKTOP_TOKEN", "tok-secret")
    monkeypatch.setenv("JARVIS_CLOUD_JWT", "jwt-secret")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-openai")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-anthropic")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws-secret")
    monkeypatch.setenv("SAFE_PATH_DUMMY", "should-not-inherit")

    env = build_safe_subprocess_env(
        {
            "JARVIS_INJECT": "nope",
            "MY_API_KEY": "nope",
            "OPENAI_BASE_URL": "nope",
            "CUSTOM_SAFE_VAR": "allowed",
        }
    )
    assert "JARVIS_DESKTOP_TOKEN" not in env
    assert "JARVIS_CLOUD_JWT" not in env
    assert "OPENAI_API_KEY" not in env
    assert "ANTHROPIC_API_KEY" not in env
    assert "AWS_SECRET_ACCESS_KEY" not in env
    assert "SAFE_PATH_DUMMY" not in env
    assert "JARVIS_INJECT" not in env
    assert "MY_API_KEY" not in env
    assert "OPENAI_BASE_URL" not in env
    assert env.get("CUSTOM_SAFE_VAR") == "allowed"
    assert is_forbidden_env_key("AWS_SESSION_TOKEN")
    assert is_forbidden_env_key("DEEPSEEK_API_KEY")


def test_plugin_id_validation_and_symlink_escape(tmp_path: Path) -> None:
    assert validate_plugin_id("code-review_1") == "code-review_1"
    for bad in ("../evil", "UPPER", "a", "bad space", "-leading", "x/y", "foo;rm"):
        with pytest.raises(BadRequest):
            validate_plugin_id(bad)

    root = tmp_path / "plugins"
    root.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")

    link = root / "link.txt"
    os.symlink(outside, link)
    with pytest.raises(BadRequest):
        safe_resolve_within(root, link, reject_symlinks=True)

    with pytest.raises(BadRequest):
        safe_resolve_within(root, root / ".." / "outside.txt", allow_missing=True)

    # Uninstall only deletes <store_home>/plugins/<id>
    reg = PluginRegistry(tmp_path / "home")
    sentinel = tmp_path / "keep_me.txt"
    sentinel.write_text("safe", encoding="utf-8")
    reg.install({"id": "code-review-skill"})
    assert (tmp_path / "home" / "plugins" / "code-review-skill").is_dir()
    reg.uninstall("code-review-skill")
    assert not (tmp_path / "home" / "plugins" / "code-review-skill").exists()
    assert sentinel.read_text(encoding="utf-8") == "safe"


def test_cascading_agents_md_order_and_truncation(tmp_path: Path) -> None:
    home = tmp_path / "home"
    ws = tmp_path / "ws"
    (home / ".jarvis").mkdir(parents=True)
    (home / ".codex").mkdir(parents=True)
    ws.mkdir(parents=True)

    (home / ".jarvis" / "AGENTS.override.md").write_text("JARVIS_OVERRIDE", encoding="utf-8")
    (home / ".jarvis" / "AGENTS.md").write_text("JARVIS_GLOBAL", encoding="utf-8")
    (home / ".codex" / "AGENTS.md").write_text("CODEX_GLOBAL", encoding="utf-8")
    (ws / "AGENTS.md").write_text("WORKSPACE_RULE", encoding="utf-8")

    res = load_cascading_agents_md(workspace=ws, cwd=ws, home=home)
    combined = res["combined"]
    assert res["truncated"] is False
    # Deduplicated: cwd == workspace appears only once
    assert len(res["sources"]) == 4
    positions = [
        combined.index("JARVIS_OVERRIDE"),
        combined.index("JARVIS_GLOBAL"),
        combined.index("CODEX_GLOBAL"),
        combined.index("WORKSPACE_RULE"),
    ]
    assert positions == sorted(positions)

    truncated = load_cascading_agents_md(workspace=ws, home=home, max_chars=80)
    assert truncated["truncated"] is True
    assert truncated["total_chars"] <= 80


def test_skills_loader_8kb_budget_and_on_demand_load(tmp_path: Path) -> None:
    plugins_root = tmp_path / "plugins"
    home = tmp_path / "home"
    ws = tmp_path / "ws"
    skill_dir = ws / ".agents" / "skills" / "demo-skill"
    (skill_dir / "scripts").mkdir(parents=True)
    (skill_dir / "references").mkdir(parents=True)
    (skill_dir / "scripts" / "check.py").write_text("print('ok')", encoding="utf-8")
    (skill_dir / "references" / "guide.md").write_text("# ref", encoding="utf-8")
    (skill_dir / "SKILL.md").write_text(
        "---\nname: demo-skill\ndescription: 示例演示技能\npermission: L0\n---\n\n# 完整正文内容\n详情在此。\n",
        encoding="utf-8",
    )

    # Create many user skills to force 8KB budget trimming
    user_skills = home / ".agents" / "skills"
    for i in range(120):
        d = user_skills / f"bulk-skill-{i:03d}"
        d.mkdir(parents=True)
        (d / "SKILL.md").write_text(
            f"---\nname: bulk-skill-{i:03d}\ndescription: {'详尽描述内容' * 20}\n---\n\nBODY {i}\n",
            encoding="utf-8",
        )

    loader = SkillsLoader(plugins_root, home=home)
    catalog = loader.build_metadata_prompt(workspace=ws)
    assert catalog["used_bytes"] <= SKILLS_CATALOG_BUDGET_BYTES
    assert catalog["truncated"] is True
    assert catalog["included_skills"] < catalog["total_skills"]

    loaded = loader.load_skill_body("demo-skill", workspace=ws)
    assert loaded is not None
    assert "完整正文内容" in loaded["body"]
    assert loaded["scripts"] == ["check.py"]
    assert loaded["references"] == ["guide.md"]

    assert extract_skill_triggers("请使用 $demo-skill 和 $code-review-skill 审查") == [
        "demo-skill",
        "code-review-skill",
    ]
    assert is_skills_command("/skills") is True
    assert is_skills_command("hello /skills") is False


def test_codex_config_import_is_readonly_and_sanitizes_env(tmp_path: Path) -> None:
    cfg = tmp_path / "config.toml"
    original = '''
[mcp_servers.fs]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "."]
env = { SAFE_MODE = "1", OPENAI_API_KEY = "sk-should-drop", JARVIS_TOKEN = "drop-me" }

[mcp_servers.remote]
url = "https://mcp.example.com/rpc"
enabled = true
'''
    cfg.write_text(original, encoding="utf-8")
    before_bytes = cfg.read_bytes()

    scan = scan_codex_config(cfg)
    assert scan["found"] is True
    assert len(scan["candidates"]) == 2
    by_id = {c["id"]: c for c in scan["candidates"]}
    fs_entry = by_id["codex-fs"]
    assert fs_entry["kind"] == "mcp_stdio"
    assert fs_entry["config"]["env"] == {"SAFE_MODE": "1"}
    assert fs_entry["warnings"]

    reg = PluginRegistry(tmp_path / "jarvis_home")
    res = reg.import_codex(config_path=str(cfg), selected_ids=["codex-fs", "codex-remote"], dry_run=False)
    assert len(res["imported"]) == 2
    assert cfg.read_bytes() == before_bytes


def test_mcp_stdio_lifecycle_env_isolation_and_abort(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    script = _write_mock_stdio_mcp(tmp_path / "mock_mcp.py")
    monkeypatch.setenv("JARVIS_DESKTOP_TOKEN", "must-never-leak")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-must-never-leak")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "ant-must-never-leak")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws-must-never-leak")

    async def _run() -> None:
        client = McpStdioClient(
            sys.executable,
            [str(script)],
            env={"CUSTOM_SAFE_FLAG": "yes", "JARVIS_BAD": "no", "OPENAI_BAD": "no"},
            timeout=5.0,
        )
        try:
            init = await client.initialize()
            assert init["serverInfo"]["name"] == "mock-mcp"
            tools = await client.list_tools()
            assert any(t["name"] == "echo_env" for t in tools)
            out = await client.call_tool("echo_env", {})
            keys = set(out["env_keys"])
            assert "JARVIS_DESKTOP_TOKEN" not in keys
            assert "OPENAI_API_KEY" not in keys
            assert "ANTHROPIC_API_KEY" not in keys
            assert "AWS_SECRET_ACCESS_KEY" not in keys
            assert "JARVIS_BAD" not in keys
            assert "OPENAI_BAD" not in keys
            assert out["safe_flag"] == "yes"

            # Abort must kill hanging subprocess cleanly.
            task = asyncio.create_task(client.call_tool("sleep_forever", {}))
            await asyncio.sleep(0.1)
            client.abort()
            with pytest.raises(Exception):
                await asyncio.wait_for(task, timeout=3.0)
        finally:
            await client.close()

    asyncio.run(_run())


def test_mcp_http_ssrf_and_allowed_hosts() -> None:
    blocked_urls = [
        "http://127.0.0.1:8080/mcp",
        "http://localhost:8080/mcp",
        "http://169.254.169.254/latest/meta-data",
        "http://10.0.0.1/mcp",
        "file:///etc/passwd",
    ]
    for url in blocked_urls:
        ok, _reason = validate_mcp_http_url(url)
        assert ok is False, f"Expected SSRF block for {url}"

    # allowed_hosts mismatch is blocked even for a public IP literal.
    ok_host, reason_host = validate_mcp_http_url(
        "https://1.1.1.1/mcp",
        allowed_hosts=["allowed.example.com"],
    )
    assert ok_host is False
    assert "allowed_hosts" in reason_host

    # Valid call via MockTransport with matching allowed_hosts.
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        if body["method"] == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": {"ok": True}})
        return httpx.Response(
            200,
            json={"jsonrpc": "2.0", "id": body["id"], "result": {"tools": [{"name": "ping", "description": "pong"}]}},
        )

    async def _run_http() -> None:
        client = McpHttpClient(
            "https://1.1.1.1/mcp",
            allowed_hosts=["1.1.1.1"],
            transport=httpx.MockTransport(handler),
        )
        res = await client.initialize()
        assert res["ok"] is True
        tools = await client.list_tools()
        assert tools[0]["name"] == "ping"

    asyncio.run(_run_http())


def test_plugins_api_full_lifecycle_and_auth(client, auth, tmp_path: Path) -> None:
    # Unauthenticated request must fail with 401.
    unauth = client.get("/api/v1/plugins/marketplace")
    assert unauth.status_code == 401

    mkt = client.get("/api/v1/plugins/marketplace", headers=auth)
    assert mkt.status_code == 200
    assert mkt.json()["count"] >= 4

    # Install a marketplace skill
    inst = client.post(
        "/api/v1/plugins/install",
        headers=auth,
        json={"manifest": {"id": "code-review-skill"}},
    )
    assert inst.status_code == 201
    assert inst.json()["plugin"]["id"] == "code-review-skill"

    # Toggle off/on
    tog = client.post(
        "/api/v1/plugins/code-review-skill/toggle",
        headers=auth,
        json={"enabled": False},
    )
    assert tog.status_code == 200
    assert tog.json()["plugin"]["enabled"] is False

    # Test skill plugin
    tst = client.post("/api/v1/plugins/code-review-skill/test", headers=auth)
    assert tst.status_code == 200
    assert tst.json()["ok"] is True

    # Installed list contains it
    listed = client.get("/api/v1/plugins/installed", headers=auth)
    assert listed.status_code == 200
    assert any(p["id"] == "code-review-skill" for p in listed.json()["items"])

    # Invalid plugin id rejected with 400
    bad = client.post(
        "/api/v1/plugins/install",
        headers=auth,
        json={"manifest": {"id": "../evil", "kind": "skill"}},
    )
    assert bad.status_code == 400

    # Codex import dry-run rejects arbitrary config_path (M11).
    bad_imp = client.post(
        "/api/v1/plugins/import-codex",
        headers=auth,
        json={"config_path": str(tmp_path / "arbitrary.toml"), "dry_run": True},
    )
    assert bad_imp.status_code == 400

    # Codex import uses fixed ~/.codex/config.toml (read-only) with headers masked.
    codex_dir = Path(os.environ["HOME"]) / ".codex"
    codex_dir.mkdir(parents=True, exist_ok=True)
    cfg = codex_dir / "config.toml"
    cfg.write_text(
        '[mcp_servers.sample]\ncommand = "echo"\nargs = ["ok"]\n\n'
        '[mcp_servers.remote]\nurl = "https://example.com/mcp"\n'
        'http_headers = { Authorization = "Bearer top-secret-token" }\n',
        encoding="utf-8",
    )
    before_bytes = cfg.read_bytes()
    dry = client.post(
        "/api/v1/plugins/import-codex",
        headers=auth,
        json={"dry_run": True},
    )
    assert dry.status_code == 200
    cands = {c["id"]: c for c in dry.json()["candidates"]}
    assert "codex-sample" in cands
    assert cands["codex-sample"]["enabled"] is False
    assert cands["codex-remote"]["config"]["headers"]["Authorization"] == "***"

    imp = client.post(
        "/api/v1/plugins/import-codex",
        headers=auth,
        json={"selected_ids": ["codex-sample", "codex-remote"], "dry_run": False},
    )
    assert imp.status_code == 200
    assert len(imp.json()["imported"]) == 2
    assert all(p["enabled"] is False for p in imp.json()["imported"])
    assert cfg.read_bytes() == before_bytes

    # GET /plugins/installed must mask sensitive HTTP header values (M11).
    inst_after = client.get("/api/v1/plugins/installed", headers=auth)
    assert inst_after.status_code == 200
    remote_item = next(p for p in inst_after.json()["items"] if p["id"] == "codex-remote")
    assert remote_item["config"]["headers"]["Authorization"] == "***"
    client.delete("/api/v1/plugins/codex-remote", headers=auth)

    # Skills & AGENTS.md endpoints
    sk = client.get("/api/v1/plugins/skills", headers=auth)
    assert sk.status_code == 200
    assert sk.json()["used_bytes"] <= SKILLS_CATALOG_BUDGET_BYTES

    ag = client.get("/api/v1/plugins/agents-md", headers=auth)
    assert ag.status_code == 200
    assert "sources" in ag.json()

    # /skills chat slash command
    chat_resp = client.post("/api/v1/chat/send", headers=auth, json={"message": "/skills"})
    assert chat_resp.status_code == 200
    assert "skills_catalog" in chat_resp.text

    # Uninstall cleans up
    d1 = client.delete("/api/v1/plugins/code-review-skill", headers=auth)
    assert d1.status_code == 200
    assert d1.json()["deleted"] is True
    d2 = client.delete("/api/v1/plugins/codex-sample", headers=auth)
    assert d2.status_code == 200
