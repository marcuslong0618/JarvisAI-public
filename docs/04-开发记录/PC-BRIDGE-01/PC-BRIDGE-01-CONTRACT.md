# PC-BRIDGE-01 REST 契约与 PcAgentAdapter 规范（Phase 0 冻结）

## 0. Phase 0 实测结论（本机 OpenCode）

- CLI 路径：`<HOME>\AppData\Local\Programs\ai.opencode.desktop\resources\opencode-cli.exe`（随桌面应用 2.4.1 附带，`opencode-cli.version` = `2.4.1`）。
- 相关子命令（已用 `--help` 实测）：
  - `run [flags] [message...]`：`--format json|default`、`--session/-s`、`--continue/-c`、`--title`、`--archived`、`--model`、`--agent`、`--auto`（自动批准权限，桥接默认不使用）。
  - `session list [--format table|json] [-n N]`：列出会话。
  - `serve`：启动 v2 API 服务（桥接不使用，避免新增常驻进程）。
- 实测 `run --format json` 输出为 **JSON Lines**，每行含 `type` 与 `sessionID`、`timestamp`。已观察到的类型：`step_start`、`retry`（含 `error.status`）、`error`（含 `error.type`、`error.message`）。未观察到的类型（如 `text`、`tool_use`、`permission`）**不得假设其结构**，适配器必须原样保留未知事件并继续解析。
- 实测阻塞：模型供应商返回 HTTP 402 `Insufficient account balance`。端到端运行会失败，属于账户余额问题，不是桥接代码问题。
- 审批：`run` 无已验证的权限回复通道。`approve` 接口在无已验证通道时返回 `501 approval_channel_unsupported`，不伪造审批成功。

## 1. 服务（pc-bridge/）

- 默认监听 `127.0.0.1:8788`；`--allow-lan` 才监听 `0.0.0.0`。
- 配置：`~/.jarvis-bridge/config.json`，结构 `{"workspaces":[{"id","name","path","default_agent"}]}`。
- 令牌：`~/.jarvis-bridge/token`，首次自动生成 32 字节 `secrets.token_urlsafe`，与 JME 完全隔离。
- 审计：`~/.jarvis-bridge/audit.jsonl`，只记录 `ts, action, workspace_id, run_id, status`，绝不记录令牌。

## 2. HTTP 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/health` | 否 | 仅 `{"status":"ok","version":"..."}` |
| GET | `/api/v1/bridge/workspaces` | 是 | 白名单项目 + 分支 + 脏文件数 |
| GET | `/api/v1/bridge/workspaces/{id}/diff` | 是 | `git diff --stat`，截断 8000 字符 |
| GET | `/api/v1/bridge/runs` | 是 | 近期运行列表 |
| GET | `/api/v1/bridge/runs/{run_id}` | 是 | 状态 + 日志尾部（最多 200 条事件） |
| POST | `/api/v1/bridge/runs` | 是 | body `{workspace_id, prompt, session_id?, agent?}`；同项目并发写锁，冲突 409 |
| POST | `/api/v1/bridge/runs/{run_id}/approve` | 是 | body `{approval_id, decision: approve\|reject}`；无通道时 501 |
| POST | `/api/v1/bridge/runs/{run_id}/cancel` | 是 | 中止进程树 |

- 鉴权：`Authorization: Bearer <token>`，`hmac.compare_digest`，缺失或错误 401。
- 路径：`workspace_id` 必须在白名单中；路径经 `realpath` 规范化后必须位于登记目录之下，否则 403。
- 运行状态：`queued | running | awaiting_approval | completed | failed | cancelled`。
- 错误体统一：`{"error":{"code":"...","message":"..."}}`。

## 3. PcAgentAdapter 协议（pc-bridge/adapters/base.py）

```
agent_type: str
is_available() -> bool
list_sessions(workspace_path) -> list[dict]
start_or_continue_run(run_id, workspace_path, prompt, session_id, on_event) -> handle
cancel_run(handle) -> None
submit_approval(handle, approval_id, decision) -> None   # 无通道时 raise ApprovalUnsupported
```

- 子进程一律 `subprocess.Popen(argv_list, shell=False, cwd=workspace)`，严禁 `shell=True` 与字符串拼接。
- Windows 中止：`taskkill /T /F /PID <pid>`；其他平台：`os.killpg`（需 `start_new_session=True`）。
- `registry`：`opencode` 已实现；`codex`、`workbuddy` 返回 `not_implemented_yet`。

## 4. 移动端契约

- 地址存 `app_settings` 键 `pc_bridge.config`（JSON：`{baseUrl}`）；令牌只存 SecureStore 键 `jarvisai.pc-bridge.token`。
- 运行中 2 秒轮询 `/runs/{id}`，空闲停止轮询。
- `pc_bridge_status` 工具：只读，仅调用 `GET /runs` 与 `GET /workspaces`。
