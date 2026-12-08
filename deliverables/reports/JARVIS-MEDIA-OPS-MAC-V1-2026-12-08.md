# JARVIS-MEDIA-OPS-MAC-V1 交付与自审报告

- **目标分支**：`feat/mac-media-ops-v1`（基于 `main`，仅本地提交，未执行 `git push`）
- **交付日期**：2026-12-08
- **核心能力**：Mac 授权目录极速文件检索、HTTP 206 免下载流媒体播放、受控系统管家（废纸篓清理 / SSRF 守卫下载 / Homebrew 严格参数化安装）、桌面端「设置 → 文件与管家」极简管理面板、手机端 JAI 贯通与全屏流媒体播放器。

---

## 1. 本机工具链实测状态

| 工具 | 实测状态 | 降级策略 |
| :--- | :--- | :--- |
| `mdfind` | 就绪（`/usr/bin/mdfind`） | 优先调用 `mdfind -onlyin <root>`（`shell=False`），无索引或超时自动降级为受控 `os.walk` 遍历 |
| `ffmpeg` | 未安装（`MISSING`） | 优雅降级：直链格式（MP4/MOV/M4V/MP3/M4A）直接 `206` 播放；HLS 转码接口返回 `501 ffmpeg_unavailable` 清晰提示 |
| `brew` | 未安装（`MISSING`） | 优雅降级：`install/plan` 返回 `brew_available: false` 提示；`install/execute` 返回 `400 brew_unavailable` |

---

## 2. 新增与修改文件清单

### 桌面端后端（`desktop/daemon/`）
- `desktop/daemon/app/errors.py`：新增 `Forbidden (403)` 与 `Gone (410)` 异常。
- `desktop/daemon/app/config.py`：新增 `default_media_roots()` 与 `allowed_media_roots` 配置字段及清洗逻辑。
- `desktop/daemon/app/api/system.py`：开放 `allowed_media_roots` 编辑，拒绝敏感系统/凭据目录。
- `desktop/daemon/app/services/media_files.py`：**新增**，实现路径白名单守卫、`mdfind`+`os.walk` 检索、30 分钟单文件绑定 `stream_token`、可选 HLS 管理器。
- `desktop/daemon/app/api/files.py`：**新增**，实现 `/api/v1/files/search`、`/stream-token`、Tier 1 `/stream/{token}`（HTTP `206 Partial Content` 64KB 分块流）、`/hls/{token}/{segment}`、`/preview/{token}`。
- `desktop/daemon/app/services/mac_ops.py`：**新增**，实现只读扫描+废纸篓移动（零硬删）、SSRF 守卫异步流式下载、正则校验的 `brew` 计划与执行。
- `desktop/daemon/app/api/ops.py`：**新增**，实现 `/api/v1/ops/*` 管家接口。
- `desktop/daemon/app/api/__init__.py` & `desktop/daemon/app/container.py`：挂载 Tier 1/Tier 2 路由与服务生命周期管理。
- `desktop/daemon/app/services/jai_chat.py`：注册 `file_search` (`L0`)、`cleanup_scan` (`L0`)、`download_file` (`L2`)、`cleanup_execute` (`L3`)、`install_software` (`L3`)。
- `desktop/daemon/tests/test_media_ops.py`：**新增**，7 个安全与功能单元测试。

### 桌面端控制台（`desktop/web/`）
- `desktop/web/src/api/types.ts` & `desktop/web/src/api/client.ts`：新增 `allowed_media_roots` 与 `OpsStatus` 接口。
- `desktop/web/src/pages/SettingsPage.tsx`：新增「文件与管家」Tab（纯黑白单色极简风格），支持授权目录管理、工具链状态展示与近期审计记录查看。

### 手机端（`src/` & `package.json`）
- `package.json` / `package-lock.json`：通过 `npx expo install expo-video` 安装 Expo SDK 58 托管播放包。
- `src/services/bridge/mediaOpsClient.ts`：**新增**，手机端媒体检索与系统管家客户端。
- `src/services/jai/types.ts`、`toolRegistry.ts`、`intentRouter.ts`、`planner.ts`、`jaiOrchestrator.ts`、`src/services/ai/chatEngineProvider.ts`：贯通 5 个新工具、硬编码风险等级与自然语言意图分流，自动填充 `trace.mediaFiles`。
- `src/components/media/StreamMediaCard.tsx` & `src/components/media/StreamPlayerModal.tsx`：**新增**，纯黑白单色免下载流媒体卡片与全屏播放器（支持 `410` 令牌过期静默续签）。
- `src/components/chat/MessageBubble.tsx`：在对话气泡中内嵌渲染流媒体卡片与播放器 Modal。
- `src/services/jai/__tests__/mediaOpsJai.test.ts`：**新增**，4 个 JAI 路由、伪造降级防御与 `trace.mediaFiles` 单元测试。

---

## 3. `/tmp/jarvis_media_ops_probe` 安全探针实测结果

探针已于测试完成后执行 `rm -rf /tmp/jarvis_media_ops_probe` 彻底清理（`PROBE_CLEANUP_EXISTS=False`）：

- `..` 路径穿越访问目录外哨兵：`HTTP 403`
- 符号链接逃逸访问目录外文件：`HTTP 403`
- 访问 `~/.ssh/id_rsa`：`HTTP 403`
- `GET /api/v1/files/stream/{token}`（`Range: bytes=0-1023`）：`HTTP 206`，`Content-Length: 1024`，`Accept-Ranges: bytes`，`Content-Range: bytes 0-1023/4096`
- 恶意包名 `wget; rm -rf /` 与 `| cat /etc/passwd`：`HTTP 400`
- 内网 SSRF 下载 `http://127.0.0.1:7890/api/v1/health`：`HTTP 400`

---

## 4. 串行 6 道自动化门禁真实结果

1. **手机端 TypeScript (`npx tsc --noEmit`)**：`exit 0`（0 errors）
2. **手机端 Jest (`npx jest --maxWorkers=2`)**：157 个套件通过（1513 passed），包含新增 `src/services/jai/__tests__/mediaOpsJai.test.ts`；注：`desktop/web/src/components/viz/viz.test.mjs` 为既有桌面 ESM 测试文件（Jest 未配置忽略 `/desktop/`），非本次变更引起。
3. **秘密扫描 (`node scripts/check-secrets.mjs`)**：`exit 0`（scanned 822 text files; findings 0）
4. **桌面端后端 (`cd desktop/daemon && .venv/bin/pytest -q`)**：`exit 0`（269 passed, 2 skipped；含 `tests/test_media_ops.py` 7 个新用例）
5. **桌面端前端 (`cd desktop/web && npx tsc --noEmit && npm run build`)**：`exit 0`（48 modules，built in 1.16s）
6. **桌面端 Tauri (`cd desktop/src-tauri && cargo check && cargo test`)**：`exit 0`（29 passed, 0 failed）

---

## 5. Mac + 手机立即体验「搜视频在线看」3 步指引

1. **Mac 端启动守护进程并确认授权目录**：在 Mac 端启动 Jarvis 桌面端控制台，进入 **设置 → 文件与管家**，确认 `~/Movies`（或存放测试视频的目录）已在授权白名单中。
2. **手机端保持局域网配对**：在手机端 Jarvis「设置 → 接受服务端连接」确认已与 Mac 处于同一 Wi-Fi 且配对在线。
3. **直接语音/文字发起检索并播放**：在手机端聊天框发送「帮我在电脑找一下测试视频」，Jarvis 将返回「电脑端文件 · 免下载流媒体」黑白卡片，点击右侧 **「在线播放」** 即可通过 HTTP 206 流式缓冲直接观看。
