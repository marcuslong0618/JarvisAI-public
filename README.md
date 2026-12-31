<div align="center">

<img src="assets/preview-v3.jpg" alt="JarvisAI 界面预览" width="100%" />

# JarvisAI

**更智能 · 更安全 · 更有价值的本地优先个人 AI 助手**

[![Stars](https://img.shields.io/github/stars/marcuslong0618/JarvisAI-public?style=flat-square&logo=github&label=Stars)](https://github.com/marcuslong0618/JarvisAI-public/stargazers)
[![Models](https://img.shields.io/badge/Models-GPT--6.3_Astra_%7C_GPT--6.2_Sol_%7C_Claude_Opus_5.6_%7C_Gemini_4_Carbon_%7C_DeepSeek_V4.1_Flash-8A2BE2?style=flat-square)](#更新记录)
[![Version](https://img.shields.io/badge/Version-3.2.2_Beta1-blue?style=flat-square)](#更新记录)
[![Cloud](https://img.shields.io/badge/Cloud-V1.0.0_(闭源)-2ea44f?style=flat-square)](#4-接入官方闭源云端服务-jarvishub可选客户端侧)

[![Mobile](https://img.shields.io/badge/Mobile-Android_%26_iOS-000000?style=flat-square&logo=android&logoColor=white)](#快速开始)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?style=flat-square&logo=react&logoColor=black)](#快速开始)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](#快速开始)
[![Python](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)](#快速开始)
[![License](https://img.shields.io/github/license/marcuslong0618/JarvisAI-public?style=flat-square)](LICENSE)

[![语言](https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-red?style=flat-square)](#社区参与)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](CONTRIBUTING.md)
[![爱发电](https://img.shields.io/badge/爱发电-支持作者-946ce6?style=flat-square)](https://ifdian.net/a/jarvisai)

**简体中文** | [English](README.en.md)

</div>

> **内测与直达**：**安卓端首轮内测于 2026-12-29 12:00 开启（限量 150 席）** ｜ [官网预注册](https://www.trumpcard.cn) ｜ [安卓主程序 APK](https://github.com/marcuslong0618/JarvisAI-public/releases/download/android-v3.1.0/JarvisAI-3.1.0-android-release.apk) ｜ [Mini-Linux 插件 APK](https://github.com/marcuslong0618/jarvis-minilinux-plugin/releases/download/v0.1.0/jarvis-minilinux-plugin-v0.1.0-arm64-v8a.apk) ｜ QQ 交流群：`678591767`

> 预览图为概念设计；云端账户体系由闭源商业版 V1 提供，部分展示能力（如主动提醒、实时语音）仍在规划或开发中。

**JarvisAI** 是本地优先的跨端个人 AI 中枢，现已演进为 <strong>「手机端 Expo App + 轻量化 Win/Mac 原生桌面端」开源单仓 + 独立闭源云端服务</strong> 的双仓架构：

- **📱 移动端（Android / iOS，Display `3.2.2 Beta1`）**：
  - JS 交互层兼容 Expo Go；Android 端支持**自建热更新（免重装 APK，SHA-256 校验与自动回滚）**。
  - 配套独立 GPLv2 插件 **`jarvis-minilinux-plugin v0.1.0`**（PRoot + Alpine，内置 Python 3.12 / Node 22 / Git），配合**聊天内 HTML 一键全屏预览弹窗**。
  - 服务商与模型管理 4 层重构：新对话默认模型、预设模型 ID 可改/删/批量粘贴添加、单模型参数微调、PIN 码加密口令分享、聊天页就地悬浮切换模型与思考档位。
  - 账号与成本体验：支持邮箱验证码登录、忘记密码重置、已登录改密；成本页独立可折叠 <strong>「积分消耗明细」</strong>；API Key 走系统原生安全存储（Android Keystore / iOS Keychain）。
- **🖥️ 桌面端（macOS / Windows `v3.2.2`）**：
  - Tauri 2 + 内嵌 Python FastAPI 守护进程，融合 **Codex Sidecar** 工作台（L0–L3 分级审批）。
  - 跨平台文件检索 × 文件管理融合（Dry-Run 批量归类与废纸篓安全删除，不做静默硬删）+ **4 套内置开源效率 Skills**。
  - 支持手机远程连接桌面端查文件、调度 Codex。
- **☁️ 云端服务（JarvisHub，闭源商业版）**：
  - 客户端四端完全开源（`Apache-2.0`），支持 BYOK 离线/自定义 Key；可选接入闭源 **JarvisHub** 体验免配置积分额度、验证码注册登录、多设备同步与商用网关（见 [NOTICE](NOTICE)）。
- **🧠 独立开源记忆生态**：面向第三方 AI 应用的独立记忆基础设施已拆分至开源仓库 [JarvisMind](https://github.com/marcuslong0618/JarvisMind)（MIT）。

> 本页信息以仓库当前代码与实跑测试为准，未实现的功能不写成已实现。

## 社区参与

本仓库是公开主开发仓，欢迎试用、提建议与贡献代码：

- **报 Bug / 提功能建议**：[Issues](https://github.com/marcuslong0618/JarvisAI-public/issues)。
- **开放讨论**：[Discussions](https://github.com/marcuslong0618/JarvisAI-public/discussions)。
- **贡献代码**：Fork 后拉分支提 PR，流程与硬性约束见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- **许可与隐私**：本仓库的开源代码与文档采用 [Apache-2.0](LICENSE)；闭源云端商业服务、个人记忆数据与 JarvisAI 品牌不在许可范围内、保留所有权利（见 [NOTICE](NOTICE)）；隐私政策见 [PRIVACY.md](PRIVACY.md)。

### 社区移植

- **HarmonyOS（鸿蒙）移植**：[kaikii98/jarvis-harmony-sandbox](https://github.com/kaikii98/jarvis-harmony-sandbox) — Expo SDK 57 / RN 0.86 经 RNOH 适配，包名 `com.jarvisai.harmony`，业务层对齐上游 `ebffc93`。真机（HUAWEI Pura 70 Pro）已验证：启动、SSE 逐字、中文记忆检索、局域网配对、SecureStore 读回；本地工作台五段（项目/文件/编辑/终端/变更）+ 红绿 Diff + 长任务流式取消；键盘 RESIZE 根治、WebView HTML 预览；busybox dlopen 进程内沙盒（echo/ls/cat/sh 四命令 exit=0，execve/自签名/childProcessManager 三条路线实测不可用）；libgit2 本地版（init/暂存/提交/日志通，无网络 push）；CPython 3.12.15 嵌入（六条验证前五 exit=0，ssl 预期失败，无 ssl/pip）；语音输入（Core Speech Kit，点 mic 转文字进输入框）；linux_exec/linux_file_ops 普通聊天工具注册。
  - 限制如实：进程内执行无子进程隔离、命令崩溃可能带崩 App、超时只能放弃等待；无 Node/npm（Hermes JS 沙盒替代）、无 pip 二进制包；分发需对方注册华为开发者联盟账号、电脑无线连接自动签名安装（调试签名 HAP 不能直接侧载）。
  - 许可：移植代码 Apache-2.0（保留上游出处）；busybox 为 GPL-2.0，源码见 busybox.net（1.36.1），分发保留许可证与源码获取方式。

---

## 更新记录

| 日期 | 版本 / 上线模块 |
|---|---|
| 2026-11-19 ~ 11-22 | JKG 知识图谱核心与 Web 控制台、JMR 记忆反思、MCE 跨会话上下文捕获与绑定 |
| 2026-11-25 | 联网搜索与网页抓取、初代电脑工作台（PC-Bridge） |
| 2026-12-04 | **2.0.1**：设置页改版、账户模块预留、关于页开源信息、新图标 |
| 2026-12-04 | **2.1.0**：手机端 + 桌面端统一单仓（`desktop/` 并入主仓）、双模 JME 与双向增量同步、桌面内置 JME + CC Switch 只读成本管控 + 电脑端模型统一管理同步、Expo Go 单开关局域网发现配对、首页「远程项目」原生 Agent 历史对话与续聊、macOS Tauri 2 原生 `.app` 一键构建 |
| 2026-12-05 | **2.1.1**：合入 Windows Tauri 2 原生打包脚本（`desktop/win/build-win-app.ps1`）与 Rust 27 项单测全绿、关闭安全与卫生遗留项（`WT-1` / `WT-2` / `PB-7`）、移除废弃 V1 独立目录（`jme/`、`pc-bridge/`）与孤立占位页、全仓测试门禁 0 failed |
| 2026-12-05 | **JAI-01 / 02（`feat/jai-01-core`）**：上线 **Jarvis Agent Intelligence 智能中枢**（三类意图分流、快慢模型省钱路由、硬编码 `L0-L3` 审批闸门、`MAX_STEPS=5` / `MAX_RETRIES=2` 有界自纠）、沉浸聊天与左侧滑出抽屉（会话置顶/搜索/头像进设置）、默认 `auto` 自主联网与 `web_search → web_fetch` 自动两步深读、8 种原生 Generative UI 可视化卡片 + Markdown 表格渲染，以及免 Key `market_quote` / `weather_forecast` / `smart_calc` 工具套件 |
| 2026-12-06 | **2.2.0**：正式发布 `v2.2.0`（修复审计 A/B/C 发现项并统一版本号）；新增手动触发的 0 元 iOS 未签名云打包工作流（`.github/workflows/build-ios-unsigned.yml`，`macos-latest` 零密钥产出 `.ipa`）；新增爱发电赞助入口（`.github/FUNDING.yml`）并更新 `JarvisAI v2.2` 宣传封面 |
| 2026-12-06 | **2.2.x（移动端极简重构与沙盒视觉引擎）**：全 App 单色极简视觉与弹簧动效重构、内置 OTA 与 GitHub Releases 更新检查、`SubpageHeader` 吸顶优化；新增 `jarvis-ui` 隔离 HTML/SVG 沙盒渲染引擎（自动渲染 Mermaid / SVG 卡片） |
| 2026-12-06 | **3.0.0（`feat/desktop-v3-command-center`，Jarvis Desktop v3.0 纯黑极简指挥中心）**：桌面端全面升级为纯黑 `#000000` / 纯白 `#FFFFFF` 单色极简体系与 5 项侧栏（`对话` / `工作台` / `记忆` / `成本` / `设置`）；统一「工作台」支持项目置顶/隐藏、`⌘+Enter` 一步直发与只读 `git diff --stat`；新增桌面「对话」页与完整 JAI 智能中枢引擎（意图分流、快慢模型路由、三态联网 + 两步深读、`L0–L3` 审批、AST 安全计算、SSRF 防护、8 大 `jarvis-viz` 原生组件 + `sandbox=""` 隔离 `jarvis-ui` 卡片、文档/图片多模态）；上线后台 `asyncio` 调度器（每日定时晨报 + SQLite Online Backup 每日热备保留最近 7 份）；升级 Tauri 2 全局快捷键（`⌥+Space` / `Alt+Space`）与托盘实时状态摘要，并修复 WKWebView `index.html` 缓存问题 |
| 2026-12-08 | **3.1.0（`feat/mac-media-ops-v1`，Mac 文件检索、免下载流媒体与受控系统管家）**：桌面端新增授权目录检索（`mdfind` + 受控遍历）、目录浏览（`/api/v1/files/browse`）、`HTTP 206 Partial Content` 分块流媒体（4 小时单文件绑定令牌 + 后缀友好流 URL）、不可读文件 `403 file_permission_denied` 精准识别、受控系统管家（废纸篓移动零硬删、SSRF 守卫异步下载、参数化 `brew` 安装）、「设置 → 文件与管家」面板，以及 **macOS 系统权限检测与重启续接引导页**；手机端贯通 `file_search` / `cleanup_scan` / `cleanup_execute` / `download_file` / `install_software` 双端 JAI 工具与 `L2/L3` 审批，上线聊天内嵌流媒体卡片 + `expo-video` 全屏播放器、抽屉独立 **「文件管理」** 页（`app/files.tsx`）及 **Infuse / VLC / nPlayer / SenPlayer** 第三方拉起与 `expo-sharing` 系统分享 |
| 2026-12-09 | **云端商业化 V1（闭源商业版，服务版本 1.0.0）**：新增独立 FastAPI 云服务（邮箱验证码注册登录 + JWT 双令牌/刷新轮换/会话吊销即时失效、积分额度与流水账本、CDK 兑换码、多设备记忆同步 `pull`/`push`）与 OpenAI 兼容 LLM 网关（`/v1/models`、`/v1/chat/completions` 含 SSE 流式；多上游渠道按优先级/权重加权调度、失败转移与冷却、单 Key 美元预算池自动熔断、缓存命中 token 单独计价、虚拟子密钥按模型授权）；上线 Vite 管理台「经营概览 / 渠道与预算池 / 虚拟子 Key / 用户与风控 / 兑换码 CDK / 模型定价与审计」6 大页与超管登录、合伙人 `RBAC`（`none` / `partner` / `super_admin`）、5 级会员身份（普通会员 / 内测专属 / 爱发电付费用户 / 核心股东 / 合作商）；桌面端新增「设置 → 账号与额度」与登录注册弹窗，登录后自动接入云端模型并在 JAI 对话中按积分计费，支持流水查询、CDK 兑换与账号注销（云端测试 20 passed） |
| 2026-12-09 | **3.1.0（Windows 端功能对齐与四端全量发布）**：Windows 桌面端完整对齐 `v3.1.0`（`Videos / Pictures / Music` 默认目录探测、盘符根标签、`$RECYCLE.BIN` / `AppData` / `NTUSER.DAT` 过滤拦截、Win32 `SHFileOperationW` 回收站清理、`winget` 参数化安装、「设置 → 文件与管家 / 系统」平台动态适配、修复 `is_safe_project_path` Windows 临时目录判定）；构建内嵌 Python 运行时的 NSIS 安装包并通过 17899 烟测，正式集齐 **macOS（`.zip`）/ Windows（`.exe`）/ Android（`.apk` 即装即用）/ iOS（`.ipa` 自签即用）** 四端至 GitHub `v3.1.0` Release（附 `SHA256SUMS.txt`） |
| 2026-12-14 ~ 12-25 | **3.2.1（极速文件搜索 V2、桌面端体验修复、官网与 Windows 秒级热更新）**：桌面端新增 `fast_search_index.py` 纯标准库 SQLite WAL + FTS5 搜索引擎（办公文档白名单、内部/敏感目录拉黑、独立只读连接、两阶段并发索引、中文 2-gram 正文穿透、GB2312 拼音首字母、自然时间/来源/格式词解析、同大小 SHA-256 跨软件去重与版本簇对比、`open/locate/copy/diff` 动作闭环），并在工作台新增「极速搜文件」黑白极简面板、`jai_chat` `file_search` 透传；修复桌面端对话区 Markdown 管道表格渲染、历史会话标题省略号与侧栏账户卡片防重叠；新增 Windows 秒级热更新脚本 `desktop/win/sync-win-hot.ps1`（改完前后端直同步已安装目录并重启，免重编 Rust/NSIS）；新增纯静态单色极简官网 `website/`（四端 `v3.1.0` 直链 + 自动系统识别 + `SHA256SUMS.txt`，可直发 Cloudflare Pages 绑定 `trumpcard.cn`） |
| 2026-12-26 | **移动端 Android 主力化 Phase 1 与云同步/持久化稳定性修复**：完成 Expo Prebuild 原生工程骨架与纯 Apache-2.0 Kotlin 沙盒桥接/前台服务设计；手机端上线纯黑白 **「Linux 沙盒」** 管理页（`app/sandbox.tsx`，支持 Android ABI/插件状态检测与非 Android 平台友好降级提示）及对话页 **「随身编程沙盒」** 开关（接入 `linux_file_ops` / `linux_exec` 契约与 `L2/L3` 审批确认条、一键中止）；对齐移动端 `/v1/sync/push` 与 `/v1/sync/pull` 命名空间契约；修复 SQLite 对话持久化外键约束（`conversations.model_id` 与 `messages.conversation_id`）及 SSE 错误帧/`reasoning_content` 吞没问题 |
| 2026-12-27 ~ 12-28 | **Codex 工作台融合、Mini-Linux AIDL 桥接、自托管双轨热更新与内测官网**：桌面端上线 **Codex 工作台**融合（`app_server_bridge` / `responses_proxy` 支持线程失效自动重建与 `local_shell`/`shell` 工具转换）、**Plugins Phase A** 内置技能与文件管理器 + 极速搜索融合（批量操作栏、文件预览抽屉），并加固云端会话超时与模型缓存；手机端通过 **AIDL 桥接**集成独立 Mini-Linux 插件、上线新手友好沙盒 UX 与对话 Agent 工具调用，修复 JarvisHub 云端模型多轮工具调用与远程桌面桥接（`PcBridgeWorkbench`）；Android 端落地**自托管应用内更新**（APK 安装器 + SHA-256 校验）与 **JS OTA 热更新**（`runtimeVersion` 锁定 + 崩溃自动回滚）；官网上线 **1 月 11 日内测预注册**（150 席位控制、自托管黑白 SVG 数学验证码与实时 API） |

---

## 快速开始

### 1. 启动手机端（Expo Go）

```bash
npm install
npx tsc --noEmit
npx expo start --lan
```

手机与电脑连接同一 Wi-Fi，用 Expo Go 扫描终端二维码即可打开（内网隔离时可加 `--tunnel`）。

### 2. 启动桌面端

#### macOS

```bash
# 开发 / 局域网联调模式（监听 0.0.0.0:7890 供手机自动发现）
./desktop/mac/start-mac.sh --lan

# 停止守护进程
./desktop/mac/stop-mac.sh

# 一键打包 macOS 原生应用（Tauri 2 .app，含内置后端与冒烟验证）
./desktop/mac/build-mac-app.sh --install
```

#### Windows（PowerShell）

```powershell
# 首次局域网联调需管理员 PowerShell 放行入站端口
New-NetFirewallRule -DisplayName "Jarvis Desktop 7890" -Direction Inbound -Protocol TCP -LocalPort 7890 -Action Allow

# 开发 / 局域网联调模式
.\desktop\win\start-win.ps1 -Lan

# 停止守护进程
.\desktop\win\stop-win.ps1

# 一键打包 Windows 原生应用（Tauri 2 NSIS 安装包，含独立冒烟验证）
.\desktop\win\build-win-app.ps1

# 仅更新 Python 后端 / React 前端时，秒级热同步到已安装桌面端（免重编 Rust/NSIS）
.\desktop\win\sync-win-hot.ps1
```

### 3. 手机一键连接电脑

1. 手机打开 App → **设置** → 打开 **「是否接受服务端连接」**；
2. 电脑端控制台进入 **「设备配对」** → 点击 **「配对连接」**；
3. 手机弹出 **6 位核对码** 确认框，核对一致点 **「同意」**，双模 JME 记忆、模型同步、CC Switch 成本与首页 **「远程项目」** 即全部自动接通。

> 局域网模式仅建议在可信家庭或办公内网使用；控制台令牌保存在 `~/.jarvis-desktop/token`（启动脚本不打印明文令牌）。

### 4. 接入官方闭源云端服务 JarvisHub（可选，客户端侧）

客户端四端（iOS / Android / macOS / Windows）完全开源（`Apache-2.0`），支持本地自带 Key（BYOK）离线或局域网使用；如需免配置体验云端模型与多端同步，可选连接官方闭源 **JarvisHub** 云端服务（服务端实现与自托管部署不随本仓库提供）：

1. 桌面端 **设置 → 账号与额度** 或手机端 **抽屉 / 设置 → 账户与额度** → 登录 / 注册；
2. 默认直连官方地址，也可在「云端服务器」填入自定义服务地址；
3. 登录后自动拉取可用云端模型，JAI 对话按积分计费，同页可查消费流水、兑换 CDK、云同步与注销账号。

### 5. 运行测试

```bash
# 手机端类型检查与全量 Jest（158 suites / 1516 tests）
npm run typecheck
npx jest --maxWorkers=2 --testPathIgnorePatterns='/desktop/'

# 桌面端 Python 守护进程测试（280 passed）
cd desktop/daemon && .venv/bin/python -m pytest -q   # Windows 用 .venv\Scripts\python.exe

# 桌面端 Web 控制台构建与 viz 清洗/解析单测
cd desktop/web && npx tsc --noEmit && npm run build && npm run test:viz

# 桌面端 Tauri Rust 单元测试（29 tests，需已安装 Rust 工具链）
cd desktop/src-tauri && cargo test
```

---

## 工程约束

- **凭据安全**：API Key 与设备令牌仅存入手机 `expo-secure-store` 与桌面受保护配置目录，绝不入明文日志、SQLite 普通表或 Git。
- **CC Switch 只读边界**：严格通过 SQLite `?mode=ro` 只读查询与 `Decimal` 金额计算，硬拦截任何对 `providers.settings_config` 的读取。
- **进程退出铁律（`PB-1`）**：Agent 任务退出状态与写锁释放只认操作系统真实进程 `wait()` 返回码，绝不信任子进程 stdout 文本。
- **Expo Go 零破坏**：移动端保持纯托管模块兼容，不引入破坏 Expo Go 的自定义原生依赖。
- **记忆权威性**：JME 是唯一权威记忆存储（在线走桌面内置 JME、离线走 App 本地 SQLite 兜底并双向增量同步），JKG/MCE/JCP 均为派生层，不建第二套权威库。
- **公开仓库红线**：推送公开仓前强制扫描密钥、个人隐私与本机绝对路径，历史旧库只读导入、严禁入库；**闭源商业层代码一律不入库**。

## 目录

下面只列开源部分；闭源云端商业服务不在本仓库中。

```text
app/                  Expo Router 手机端页面（聊天 / 文件管理 / 记忆 / 成本控制 / 设置 / 知识图谱）
src/                  手机端服务（双模 JME、JAI 智能中枢、免 Key 工具套件、局域网发现配对、模型同步、远程 Agent 客户端）、8 种原生 Generative UI 可视化组件、状态与组件
desktop/daemon/       桌面端 Python 守护进程（内置 JME、Agent 桥接引擎、CC Switch 看板、模型与设备配对）
desktop/web/          桌面端 React + TypeScript 控制台
desktop/src-tauri/    Tauri 2 跨平台原生外壳与系统托盘（macOS / Windows）
desktop/mac/          macOS 启动、停止、LaunchAgent 与 .app 一键构建脚本
desktop/win/          Windows 启动、停止、E2E 与原生安装包构建脚本
tests/                手机端单元与数据库测试
docs/                 项目文档与路线图（含 08-路线图/）
deliverables/         阶段交付与独立审计报告
```

---

## 未来开发愿景

> 以下是**长期规划与当前路线状态**，依据《JarvisAI 长期产品战略与技术研发计划书 V2.0》（2026-12-03，详见 `docs/08-路线图/`）。远期项目启动前均须核对当前仓库代码并出具独立任务书，不预设固定完成日期。

### 长期目标

把 JarvisAI 做成以用户为中心的**本地优先个人 AI 操作系统**：融合双模长期记忆、跨会话上下文、知识关系、桌面原生伴侣、远程操控本地 Coding Agent、智能决策、安全执行、主动智能、多模态与自然语音，并通过独立开源记忆中枢 [JarvisMind](https://github.com/marcuslong0618/JarvisMind) 向生态开放。

### 三端融合与三层架构

| 层次 | 职责与代表模块 |
|---|---|
| **用户交互与终端层** | 手机端（iOS / Android Expo Go）、轻量化桌面端（macOS / Windows Tauri 2 原生客户端）、可选 Linux 远程中枢 |
| **云端与商业化层（闭源）** | 独立商业版云服务（账户与积分额度、兼容 LLM 网关与多上游预算池、CDK、管理台 RBAC）——源码闭源、不在本仓库；可选 Linux 远程中枢中继 |
| **智能能力与执行层** | JAI（智能中枢）、JAR（统一安全执行与审批运行时，衔接桌面 Agent 桥接）、JCP、JPA、JMM、JVA |
| **记忆基础设施层** | JME（双模统一接口 + 双向增量同步）、JMR（隐私/权限/治理）、JKG（派生知识图谱）、MCE（跨会话长期上下文） |

### 默认开发顺序与当前进度（2026-12-28）

| # | 项目 | 定位 | 优先级 | 当前状态 |
|---|---|---|---|---|
| 1 | `JKG-INT-02/03/04` | 知识图谱集成、只读管理与能力完善 | P0 | ✅ 代码基线已落地 |
| 2 | `MCE-01` | 跨会话、跨项目长期上下文恢复 | P0 | ✅ 代码基线已落地 |
| 3 | `JME-API-01 / OPEN-01` | 对外公开 API、SDK 与独立开源记忆基础设施 | P1 | ✅ 已独立开源为 [JarvisMind](https://github.com/marcuslong0618/JarvisMind) |
| 4 | `SEC-CLOSURE-01` | 遗留安全债（`PB-1`/`WT-1`/`WT-2`/`JB-1`/`PB-7`）与公开仓隐私清理 | P0 | ✅ 已于 `v2.1.1` 清零 |
| 5 | `JME-UNIFIED-01` | JME 双模统一记忆系统（桌面内置 + App 离线兜底 + 双向同步 + 旧库只读导入） | P0 | ✅ 已于 `v2.1.0` 落地 |
| 6 | `DESKTOP-NATIVE-01` | 轻量化 Win/Mac 原生客户端（Tauri 2 + 内置 JME + CC Switch + 原生 Agent 会话） | P0 | ✅ 已升级至 **v3.2.x**（纯黑极简指挥中心、JAI 对话引擎、极速搜索 V2 与文件管理融合、Codex 工作台融合、Plugins Phase A、HTTP 206 流媒体、受控管家） |
| 7 | `MOBILE-CONNECT-01` | Expo Go 单开关发现配对 + 首页「远程项目」原生 Agent 续聊 + 模型双向同步 + 独立文件管理 + Android 沙盒与自托管热更新 | P0 | ✅ 已于 `v2.1.0` 落地，并在 `v3.1.0` 接入文件管理页与流媒体播放；2026-12-27~28 完成 Mini-Linux AIDL 桥接、远程桌面桥接、云端多轮工具调用及 Android 自托管 APK/OTA 热更新闭环 |
| 8 | `LINUX-HUB-01` | Linux 远程记忆服务端与多设备中继（支持外出 5G / Tailscale 跨网漫游） | P1 | ⏳ 下一阶段规划（闭源商业版已提供多设备记忆同步与网关 V1 作为前置） |
| 9 | `JAI-01` | 智能中枢：快慢模型路由、自主三态联网、`web_search -> web_fetch` 两步深读、8 种声明式可视化、免 Key 工具套件（行情/天气/计算）与 `L0–L3` 审批验证 | P1 | ✅ 已于主线落地 |
| 10 | `JAR-01` | 安全执行运行时：L0–L3 权限分级、幂等、审计、高风险人工确认 | P1 | ⏳ 规划中（`L0–L3` 分级与人工确认已在 `JAI-01` 率先落地，后续承接桌面桥接引擎） |
| 11 | `JCP-01` | 认知画像：从 JME/JKG 派生，严格区分事实与系统推断 | P2 | ⏳ 规划中 |
| 12 | `JPA-01` | 主动智能：五级渐进权限（观察 → 建议 → 授权后执行） | P2 | 🚧 桌面端已落地定时晨报与 JME 每日热备调度器雏形（`v3.0.0`） |
| 13 | `JMM-01` | 多模态记忆：图片、语音、视频、文档（原始文件与结构化记忆分离） | P2 | ⏳ 规划中 |
| 14 | `JVA-01` | 实时语音：低延迟可打断连续对话，未来支持唤醒词 | P2 | ⏳ 规划中 |
| 15 | `CLOUD-V1` | 云端账户、积分额度与 [OI] 兼容 LLM 网关、CDK 与商业化管理台（闭源） | P1 | ✅ 已于商业版 V1.0.0 落地（桌面端已接入「账号与额度」） |

> 优先级表示路线顺序，不代表风险高低，也不代表工期。

### 阶段重点

- **已完成基线（1–7 & 9，至 `v3.2.x`）**：形成「手机端 Expo App + Mac/Win Tauri 2 原生桌面端」统一单仓，双模 JME 双向同步、单开关局域网自动发现配对、电脑端模型统一管理、CC Switch 只读成本看板与统一「工作台」全部跑通；手机端与桌面端均已对齐 `JAI-01` 智能中枢、双引擎可视化渲染（`jarvis-viz` 8 类原生组件 + `jarvis-ui` 沙盒卡片）、三态自主联网与免 Key 实时工具套件；桌面端进一步落地极速文件搜索 V2 与文件管理融合、Codex 工作台融合、Plugins Phase A、每日定时晨报、SQLite Online Backup 热备、`⌥+Space` / `Alt+Space` 全局快捷键、跨平台文件检索与 HTTP 206 免下载流媒体、受控系统管家及 macOS 权限引导页；手机端同步上线独立「文件管理」页、远程桌面桥接、Mini-Linux AIDL 插件沙盒、Android 自托管 APK 与 JS OTA 双轨热更新，并完成四端 Release 与内测预注册官网上线。
- **云端商业化基线（`CLOUD-V1`，闭源）**：商业版已跑通邮箱验证码注册登录、积分额度与流水、CDK 兑换、[OI] 兼容网关（多渠道加权调度 + 单 Key 美元预算熔断 + 缓存命中计价 + 虚拟子 Key）、管理台 6 大页与合伙人 RBAC，桌面端「设置 → 账号与额度」可完成登录、查流水、兑换与注销。
- **下一阶段（8：`LINUX-HUB-01`）**：提供可选的 Linux Docker 独立部署与反向长连接中继，解决电脑关机或外出切 5G 时的跨网漫游与多设备（公司 Windows + 家里 Mac）统一调度。
- **远期智能与行动阶段（10–14）**：承接 `JAI-01` 已落地的 `L0–L3` 分级闸门，演进 JAR 统一安全执行运行时（幂等与审计）、JCP 派生认知画像、JPA 授权主动智能、JMM 多模态记忆与 JVA 实时语音交互。

### 贯穿全程的架构约束

1. JME 是唯一权威记忆存储（在线走桌面内置 JME、离线走 App 本地库并双向同步）；JKG、MCE、JCP 均为派生层，不建第二套权威库。
2. JMR 统一负责隐私、权限、治理与审计，任何入口不得绕过。
3. JME v6 Schema 保持冻结，任何 Schema 变更与生产迁移须单独审批并配备份/回滚方案。
4. 规则提取优先于 LLM 提取；PII 默认不进入知识图谱，凭证类信息一律不得进入。
5. Actor 字符串本身不构成真实身份认证证明；外部网页、文件、工具与 Agent 输出一律按不可信输入处理（已强制标签中和与 SSRF 防护）。
6. 移动端保持 Expo Go 兼容；CC Switch 强制只读且隔离 `settings_config`；执行器退出码只认进程 `wait()`（`PB-1`）。
7. 公开仓库提交与推送前必须通过密钥与隐私扫描门禁。

### 工程质量方向

五级测试（单元、集成、API 契约、安全、端到端）叠加记忆专项测试（离线双向同步、遗忘闭环、跨项目隔离、在线备份恢复）；SQLite 优先采用 Online Backup API 做一致性备份与恢复演练；逐步引入 OpenTelemetry（日志严禁记录明文凭证与敏感内容）；参考 NIST AI RMF 与 OWASP API Security Top 10 持续治理提示词注入与自动化执行风险。

### 进入下一阶段前的退出条件

每个阶段须完整经过设计、实现、全量测试（0 failed）、独立只读审计（含项目外临时探针）与公开仓隐私门禁，绝不以「代码写完」替代交付标准。当前主线已完成 `v3.1.0` 全栈基线（手机端 `158 suites / 1516 tests`、桌面 Python `280 passed`、Tauri Rust `29 passed` 全绿），后续进入 `LINUX-HUB-01` 前重点补齐日常真机长期稳定性与多设备切换体验。

---

## 支持项目

如果 JarvisAI 对你有帮助，欢迎通过 [爱发电](https://ifdian.net/a/jarvisai) 赞助支持作者。你的赞助将用于支持多端适配与持续开源迭代；未来上架 App Store 时，早期赞助者可享 TestFlight 抢先内测与商店版权益。
