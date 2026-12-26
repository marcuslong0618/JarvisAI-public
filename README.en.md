<div align="center">

<img src="assets/preview-v3.jpg" alt="JarvisAI UI Preview" width="100%" />

# JarvisAI

**Smarter · Safer · More Valuable Local-First Personal AI Assistant**

[![Stars](https://img.shields.io/github/stars/marcuslong0618/JarvisAI-public?style=flat-square&logo=github&label=Stars)](https://github.com/marcuslong0618/JarvisAI-public/stargazers)
[![Models](https://img.shields.io/badge/Models-GPT--6.2_Astra_%7C_Claude_Haiku_5.5_%7C_Claude_Sonnet_5.5_%7C_Qwen4--Max_%7C_DeepSeek_V4.1_Flash-8A2BE2?style=flat-square)](#release-history)
[![Version](https://img.shields.io/badge/Version-3.1.0-blue?style=flat-square)](#release-history)
[![Cloud](https://img.shields.io/badge/Cloud-V1.0.0_(closed--source)-2ea44f?style=flat-square)](#4-connect-to-the-cloud-commercial-service-optional-client-side)

[![iOS](https://img.shields.io/badge/iOS-Expo_Go-000000?style=flat-square&logo=apple&logoColor=white)](#quick-start)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?style=flat-square&logo=react&logoColor=black)](#quick-start)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](#quick-start)
[![Python](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)](#quick-start)
[![License](https://img.shields.io/github/license/marcuslong0618/JarvisAI-public?style=flat-square)](LICENSE)

[![Language](https://img.shields.io/badge/Language-English-red?style=flat-square)](#community)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](CONTRIBUTING.md)

[简体中文](README.md) | **English**

</div>

> The preview image is a conceptual design; the cloud account system is served by the closed-source commercial V1, while some showcased features (such as proactive reminders and real-time voice) are still planned or in development.

**JarvisAI** is a local-first, cross-device personal AI hub built as an **open-source monorepo for the mobile Expo App and the lightweight Windows/macOS native desktop client, plus a separate closed-source cloud service**:

- **Mobile App (iOS / Android, 100% Expo Go compatible)**: React Native 0.88 + Expo SDK 58 + TypeScript; full-screen immersive chat with a left slide-out drawer (including a dedicated **File Manager** screen and avatar-to-Settings button); built-in **JAI Agent Hub** (fast/primary model-tier routing, hardcoded `L0-L3` approval gate, 3-state autonomous web search with `web_search → web_fetch` 2-step deep read, 8 native Generative UI cards, zero-key market/weather/local-calc tools, and desktop file search & controlled ops tools); supports download-free HTTP 206 native streaming and external handoff to **Infuse / VLC / nPlayer / SenPlayer** plus system sharing; offline JME memory store with `expo-secure-store` credentials and single-toggle LAN desktop pairing.
- **Desktop Client (macOS & Windows native apps, `desktop/`)**: Tauri 2 (native window + system tray) + embedded Python FastAPI daemon + React console; includes a full built-in JME memory engine (supporting read-only import from legacy `jme.db`), **CC Switch** read-only cost governance (strictly blocking reads of secret fields), unified desktop model management and two-way sync, automatic discovery of local agent projects and session histories (`OpenCode` / `Claude Code` / `Codex` / `DSH`), **Cross-Platform (macOS & Windows) File Search & HTTP 206 Streaming Engine** (path whitelist & traversal guard, 4-hour single-file tokens), **Controlled System Ops** (macOS Trash / Windows Recycle Bin cleanup with zero hard deletes, SSRF-guarded downloads, parameterized `brew` / `winget` install), and a **macOS Permissions Guide** with restart-resume.
- **Cloud Commercial Service (JarvisHub V1.0.0, closed source)**: All four client platforms (iOS / Android / macOS / Windows) are 100% open source (`Apache-2.0`) and support local Bring-Your-Own-Key (BYOK) offline or LAN usage; users may optionally connect to the official closed-source **JarvisHub** cloud service for zero-config credit-based models, email-OTP auth, CDK redemption, multi-device sync, and the commercial LLM gateway. **Its server-side implementation and admin console are proprietary and are not part of this repository, nor licensed with it** (see [NOTICE](NOTICE)). Both desktop **Settings → Account & Credits** and mobile **Drawer / Settings → Account & Credits** connect directly.
- **Standalone Open-Source Memory Ecosystem**: The standalone memory infrastructure for third-party AI applications has been extracted to the open-source repository [JarvisMind](https://github.com/marcuslong0618/JarvisMind) (MIT).

> Everything on this page reflects the current repository code and verified test runs; unimplemented features are never presented as implemented.

## Community

This repository is the public main development repository. Feedback, suggestions, and contributions are welcome:

- **Bug Reports / Feature Requests**: [Issues](https://github.com/marcuslong0618/JarvisAI-public/issues).
- **Open Discussions**: [Discussions](https://github.com/marcuslong0618/JarvisAI-public/discussions).
- **Contributing**: Fork and open a pull request from a feature branch; see [CONTRIBUTING.md](CONTRIBUTING.md) for workflow and hard constraints.
- **License & Privacy**: Code and documentation are licensed under [Apache-2.0](LICENSE); personal memory data and the JarvisAI brand are excluded from the license with all rights reserved (see [NOTICE](NOTICE)); see [PRIVACY.md](PRIVACY.md) for the Privacy Policy.

---

## Release History

| Date | Version / Modules Shipped |
|---|---|
| 2026-11-19 ~ 11-22 | JKG knowledge graph core & Web console, JMR memory reflection, MCE cross-session context capture & binding |
| 2026-11-25 | Web search & page fetching, initial PC workbench (`PC-Bridge`) |
| 2026-12-04 | **2.0.1**: Settings redesign, account module scaffold, open-source licenses & about page, new app icons |
| 2026-12-04 | **2.1.0**: Unified mobile + desktop monorepo (`desktop/` merged into main), dual-mode JME with two-way incremental sync, built-in desktop JME + CC Switch read-only cost governance + unified desktop model sync, Expo Go single-toggle LAN discovery & pairing, home-screen "Remote Projects" native agent history & resume, one-click macOS Tauri 2 `.app` build |
| 2026-12-05 | **2.1.1**: Merged Windows Tauri 2 native build script (`desktop/win/build-win-app.ps1`) with all 27 Rust unit tests green, closed security & hygiene items (`WT-1` / `WT-2` / `PB-7`), removed deprecated V1 standalone directories (`jme/`, `pc-bridge/`) and orphan placeholder pages, full-repo test gates passing with 0 failures |
| 2026-12-05 | **JAI-01 / 02 (`feat/jai-01-core`)**: Shipped **Jarvis Agent Intelligence** orchestrator (rule-first intent routing, fast/primary model-tier routing, hardcoded `L0-L3` approval gate, bounded `MAX_STEPS=5` / `MAX_RETRIES=2` self-correction), immersive chat with left slide-out drawer (pin/search/avatar-to-settings), 3-state `auto` web search with automatic `web_search → web_fetch` 2-step deep read, 8 native Generative UI visualization cards + Markdown table rendering, and zero-key `market_quote` / `weather_forecast` / `smart_calc` tools |
| 2026-12-06 | **2.2.0**: Released `v2.2.0` (fixed audit A/B/C findings and unified versioning); added manual zero-cost unsigned iOS cloud build workflow (`.github/workflows/build-ios-unsigned.yml`, `macos-latest` producing `.ipa` without signing keys); added Afdian sponsorship link (`.github/FUNDING.yml`) and updated `JarvisAI v2.2` banner |
| 2026-12-06 | **2.2.x (Mobile Monochrome Polish & Sandboxed Visual Engine)**: Full-app monochrome UI & spring motion refactor, built-in OTA & GitHub Releases update check, sticky `SubpageHeader`; added `jarvis-ui` sandboxed HTML/SVG visual card engine (auto-rendering Mermaid / SVG cards) |
| 2026-12-06 | **3.0.0 (`feat/desktop-v3-command-center`, Jarvis Desktop v3.0 Monochrome Command Center)**: Upgraded desktop UI to pure black `#000000` / pure white `#FFFFFF` monochrome system with 5-item sidebar (`Chat` / `Workbench` / `Memory` / `Cost` / `Settings`); unified Workbench with project pin/hide, `⌘+Enter` one-step dispatch & read-only `git diff --stat`; shipped Desktop Chat & full JAI engine (intent routing, fast/primary routing, 3-state web search + 2-step deep read, `L0–L3` human approval, AST safe calculator, SSRF guard, 8 native `jarvis-viz` components + `sandbox=""` `jarvis-ui` cards, multimodal image/document support); added `asyncio` background scheduler (daily morning briefing + daily SQLite Online Backup retaining last 7 copies); upgraded Tauri 2 global shortcut (`⌥+Space` / `Alt+Space`), live tray summary, and `no-store` header to prevent stale WKWebView `index.html` caching |
| 2026-12-08 | **3.1.0 (`feat/mac-media-ops-v1`, Mac File Search, Download-Free Streaming & Controlled System Ops)**: Desktop added authorized file search (`mdfind` + guarded walk), directory browsing (`/api/v1/files/browse`), `HTTP 206 Partial Content` chunked streaming (4-hour single-file tokens with filename-suffixed URLs), clear `403 file_permission_denied` handling for unreadable files, controlled system ops (Trash-only cleanup, SSRF-guarded async downloads, parameterized `brew` install), Settings → "Files & Ops" panel, and a **macOS Permissions Guide** with restart-resume; Mobile wired `file_search` / `cleanup_scan` / `cleanup_execute` / `download_file` / `install_software` into JAI with `L2/L3` approval, added in-chat streaming cards + `expo-video` fullscreen player, a dedicated **File Manager** screen (`app/files.tsx`), and **Infuse / VLC / nPlayer / SenPlayer** external playback handoff + `expo-sharing` system share |
| 2026-12-09 | **Cloud Commercial V1 (closed-source commercial build, service version 1.0.0)**: added a standalone FastAPI cloud service (email-OTP registration/login with JWT access/refresh rotation and immediate session revocation, credit balance & ledger, CDK redeem codes, multi-device memory sync `pull`/`push`) and an [OI]-compatible LLM gateway (`/v1/models`, `/v1/chat/completions` with SSE streaming; priority/weighted multi-upstream dispatch, failover with cooldown, per-key USD budget pools with automatic circuit breaking, cache-hit token pricing, virtual sub-keys scoped per model); shipped a Vite admin console with 6 pages (Overview / Channels & Budget Pools / Virtual Sub-Keys / Users & Risk Control / Redeem Codes / Model Pricing & Audit), super-admin login, partner `RBAC` (`none` / `partner` / `super_admin`), and 5 membership tiers (Member / Beta / Afdian Supporter / Core Backer / Partner); desktop added **Settings → Account & Credits** with a sign-in modal, auto-wiring cloud models so JAI chat bills credits, plus ledger lookup, CDK redemption and account deletion (cloud suite `20 passed`) |
| 2026-12-09 | **3.1.0 (Windows Alignment & 4-Platform Release)**: Aligned Windows desktop with `v3.1.0` (`Videos / Pictures / Music` default media probing, drive root labels, `$RECYCLE.BIN` / `AppData` / `NTUSER.DAT` skip & guard, Win32 `SHFileOperationW` Recycle Bin cleanup, parameterized `winget` install, platform-adaptive Settings UI, and `is_safe_project_path` temp-dir guard on Windows); built the bundled-Python NSIS installer (`Jarvis-Desktop-v3.1.0-Windows-x64-setup.exe`) with 17899 smoke tests passing, and completed the 4-platform GitHub `v3.1.0` Release (**macOS `.zip` / Windows `.exe` / Android `.apk` ready-to-install / iOS `.ipa` self-sign**, with `SHA256SUMS.txt`) |
| 2026-12-14 ~ 12-25 | **3.2.1 (Fast File Search V2, Desktop UI Polish, Official Website & Windows Hot-Sync)**: Added `fast_search_index.py` pure-stdlib SQLite WAL + FTS5 engine on Desktop (office-doc whitelist, internal/sensitive-dir blacklist, dedicated read-only query connections, two-phase concurrent indexing, Chinese 2-gram body search, GB2312 pinyin initials, natural time/source/format query parsing, size-grouped SHA-256 cross-app deduplication & version clustering, and `open/locate/copy/diff` actions) with a monochrome "Fast File Search" Workbench panel and `jai_chat` `file_search` enrichment; fixed Desktop Markdown pipe-table rendering, chat session title ellipsis, and sidebar account card layout; added `desktop/win/sync-win-hot.ps1` for seconds-level Windows hot-sync without rebuilding Rust/NSIS; added static monochrome official website under `website/` (`v3.1.0` 4-platform direct links, OS auto-detection, and `SHA256SUMS.txt` ready for Cloudflare Pages `trumpcard.cn`) |
| 2026-12-26 | **Mobile Android Phase 1 & Cloud Sync / Persistence Hardening**: Completed Expo Prebuild native project & pure Apache-2.0 Kotlin sandbox bridge/foreground-service design; shipped monochrome **Linux Sandbox** manager (`app/sandbox.tsx`, with Android ABI/plugin status & clean iOS non-Android notice) and in-chat **Portable Coding Sandbox** toggle (`linux_file_ops` / `linux_exec` with `L2/L3` approval bar and one-tap abort); aligned `/v1/sync/push` & `/v1/sync/pull` namespace contracts; fixed SQLite foreign-key constraints (`conversations.model_id` & `messages.conversation_id`) and SSE error/`reasoning_content` handling |

---

## Quick Start

### 1. Start the Mobile App (Expo Go)

```bash
npm install
npx tsc --noEmit
npx expo start --lan
```

Connect your phone and computer to the same Wi-Fi network, then scan the terminal QR code with Expo Go (add `--tunnel` if local network isolation is active).

### 2. Start the Desktop Client

#### macOS

```bash
# Development / LAN mode (binds 0.0.0.0:7890 for mobile auto-discovery)
./desktop/mac/start-mac.sh --lan

# Stop the daemon
./desktop/mac/stop-mac.sh

# Build macOS native .app in one command (Tauri 2 .app with embedded backend & smoke test)
./desktop/mac/build-mac-app.sh --install
```

#### Windows (PowerShell)

```powershell
# First-time LAN pairing: allow inbound port 7890 in an elevated PowerShell
New-NetFirewallRule -DisplayName "Jarvis Desktop 7890" -Direction Inbound -Protocol TCP -LocalPort 7890 -Action Allow

# Development / LAN mode
.\desktop\win\start-win.ps1 -Lan

# Stop the daemon
.\desktop\win\stop-win.ps1

# Build Windows native installer in one command (Tauri 2 NSIS installer with isolated smoke test)
.\desktop\win\build-win-app.ps1

# Hot-sync Python daemon / React web updates directly to installed app (skips Rust/NSIS rebuild)
.\desktop\win\sync-win-hot.ps1
```

### 3. One-Tap Phone-to-Desktop Pairing

1. On your phone, open the app → **Settings** → turn on **"Accept Desktop Connection"**;
2. On the desktop console, open **"Device Pairing"** → click **"Pair"**;
3. A **6-digit verification code** modal pops up on the phone; verify that both screens match and tap **"Approve"** to automatically link dual-mode JME memory, model sync, CC Switch cost tracking, and **"Remote Projects"** on the home screen.

> LAN mode should only be used on trusted home or office networks; the console bearer token is stored at `~/.jarvis-desktop/token` (startup scripts never print tokens in plaintext).

### 4. Connect to Official Closed-Source JarvisHub Cloud (Optional, Client Side)

All four clients (iOS / Android / macOS / Windows) are 100% open source (`Apache-2.0`) and support local Bring-Your-Own-Key (BYOK) offline and LAN usage. Optionally connect to the official closed-source **JarvisHub** cloud service for zero-config credit-based models (its server implementation and self-hosting setup are not published with this repository):

1. Open desktop **Settings → Account & Credits** or mobile **Drawer / Settings → Account & Credits** → Sign in / Register;
2. Use the default official endpoint or enter a custom JarvisHub server URL;
3. Once signed in, cloud models are fetched automatically and billed by credits; the same page provides ledger history, CDK redemption, preference sync, and account deletion.

### 5. Run Tests

```bash
# Mobile TypeScript check & full Jest suite (158 suites / 1516 tests)
npm run typecheck
npx jest --maxWorkers=2 --testPathIgnorePatterns='/desktop/'

# Desktop Python daemon tests (280 passed)
cd desktop/daemon && .venv/bin/python -m pytest -q   # On Windows use .venv\Scripts\python.exe

# Desktop Web console build & viz sanitizer/parser tests
cd desktop/web && npx tsc --noEmit && npm run build && npm run test:viz

# Desktop Tauri Rust unit tests (29 tests, requires Rust toolchain)
cd desktop/src-tauri && cargo test
```

---

## Engineering Constraints

- **Credential Security**: API keys and device tokens are stored only in mobile `expo-secure-store` and protected desktop config directories—never in plaintext logs, regular SQLite tables, or Git.
- **CC Switch Read-Only Boundary**: Queries strictly use SQLite `?mode=ro` URIs and `Decimal` currency math, hard-blocking any read of `providers.settings_config`.
- **Process Exit Rule (`PB-1`)**: Agent run completion state and workspace write-lock release rely exclusively on the OS process `wait()` exit code—never on parsing child stdout text.
- **Zero Expo Go Breakage**: The mobile app remains 100% compatible with Expo Go managed modules without introducing breaking custom native dependencies.
- **Memory Authority**: JME is the single authoritative memory store (desktop built-in JME when online, local App SQLite fallback with two-way incremental sync when offline); JKG, MCE, and JCP are derived layers with no competing authoritative store.
- **Public Repository Redline**: Pushing to the public repository requires passing secret, privacy, and local absolute-path scans; legacy databases may only be imported read-only and must never be committed. Closed-source commercial code never enters this repository.

## Directory Layout

Only the open-source parts are listed; the closed-source cloud service is not in this repository.

```text
app/                  Expo Router mobile screens (Chat / File Manager / Memory / Cost Control / Settings / Knowledge Graph)
src/                  Mobile services (dual-mode JME, JAI intelligence hub, zero-key tools, LAN discovery & pairing, model sync, remote agent client), 8 native Generative UI components, stores & components
desktop/daemon/       Desktop Python daemon (embedded JME, agent bridge engine, CC Switch dashboard, model registry & device pairing)
desktop/web/          Desktop React + TypeScript web console
desktop/src-tauri/    Tauri 2 cross-platform native shell & system tray (macOS / Windows)
desktop/mac/          macOS start, stop, LaunchAgent & .app build scripts
desktop/win/          Windows start, stop, E2E & native NSIS installer build scripts
tests/                Mobile unit and database tests
docs/                 Project documentation & roadmaps (including 08-路线图/)
deliverables/         Milestone delivery and independent audit reports
```

---

## Future Vision & Roadmap

> Below is the **long-term roadmap and current status**, based on the *JarvisAI Long-Term Product Strategy and R&D Plan V2.0* (2026-12-03; see `docs/08-路线图/`). Future items require code verification and a dedicated task spec before kickoff, with no fixed target dates assumed.

### Long-Term Goal

Build JarvisAI into a user-centric, **local-first personal AI operating system**: combining dual-mode long-term memory, cross-session context, knowledge relationships, a native desktop companion, remote control of local coding agents, intelligent decision-making, safe execution, proactive intelligence, multimodality, and natural voice—while opening its memory core to the ecosystem via [JarvisMind](https://github.com/marcuslong0618/JarvisMind).

### Three-Terminal & Three-Layer Architecture

| Layer | Responsibilities & Representative Modules |
|---|---|
| **User Interaction & Client Layer** | Mobile app (iOS / Android Expo Go), lightweight desktop clients (macOS / Windows Tauri 2 native apps), optional Linux remote hub |
| **Cloud & Commercialization Layer (closed source)** | Standalone commercial cloud service (accounts & credits, [OI]-compatible LLM gateway with multi-upstream budget pools, CDK, admin RBAC)—source closed, not in this repository; optional Linux remote hub relay |
| **Intelligence & Execution Layer** | JAI (intelligence hub), JAR (unified safe execution & approval runtime bridged with desktop agents), JCP, JPA, JMM, JVA |
| **Memory Infrastructure Layer** | JME (dual-mode unified interface + two-way incremental sync), JMR (privacy/permissions/governance), JKG (derived knowledge graph), MCE (cross-session long-term context) |

### Default Development Order & Current Progress (2026-12-26)

| # | Project | Role | Priority | Status |
|---|---|---|---|---|
| 1 | `JKG-INT-02/03/04` | Knowledge graph integration, read-only management & refinement | P0 | ✅ Code baseline landed |
| 2 | `MCE-01` | Cross-session, cross-project long-term context recovery | P0 | ✅ Code baseline landed |
| 3 | `JME-API-01 / OPEN-01` | Public API, SDK & standalone open-source memory infrastructure | P1 | ✅ Open-sourced as [JarvisMind](https://github.com/marcuslong0618/JarvisMind) |
| 4 | `SEC-CLOSURE-01` | Legacy security debt (`PB-1`/`WT-1`/`WT-2`/`JB-1`/`PB-7`) & public repo privacy cleanup | P0 | ✅ Cleared in `v2.1.1` |
| 5 | `JME-UNIFIED-01` | Dual-mode unified JME (desktop built-in + app offline fallback + two-way sync + legacy read-only import) | P0 | ✅ Shipped in `v2.1.0` |
| 6 | `DESKTOP-NATIVE-01` | Lightweight Win/Mac native clients (Tauri 2 + built-in JME + CC Switch + native agent sessions) | P0 | ✅ Upgraded to **v3.1.0** (Monochrome Command Center, Desktop JAI chat, file search & HTTP 206 streaming, controlled ops, macOS permissions guide) |
| 7 | `MOBILE-CONNECT-01` | Expo Go single-toggle discovery & pairing + home-screen "Remote Projects" resume + two-way model sync + File Manager + Android Sandbox Phase 1 | P0 | ✅ Shipped in `v2.1.0`; expanded in `v3.1.0` with File Manager & streaming; 2026-12-26 landed Android Sandbox Phase 1 UI/bridge & sync/SQLite stability fixes |
| 8 | `LINUX-HUB-01` | Linux remote memory server & multi-device relay (for cellular 5G / Tailscale cross-network roaming) | P1 | ⏳ Next phase planned (the closed-source commercial build already ships V1 memory sync & gateway as the prerequisite) |
| 9 | `JAI-01` | Intelligence hub: fast/slow routing, 3-state autonomous web search, `web_search -> web_fetch` 2-step deep read, 8 declarative viz cards, zero-key tools (market/weather/calc) & `L0–L3` approval/verification | P1 | ✅ Landed on main |
| 10 | `JAR-01` | Safe execution runtime: L0–L3 permission tiers, idempotency, auditing & high-risk confirmation | P1 | ⏳ Planned (`L0–L3` tiers & confirmation already landed via `JAI-01`; extends desktop bridge engine) |
| 11 | `JCP-01` | Cognitive profile: derived from JME/JKG, strictly separating facts from system inferences | P2 | ⏳ Planned |
| 12 | `JPA-01` | Proactive intelligence: 5 progressive permission tiers (observe → suggest → act after approval) | P2 | 🚧 Desktop daily morning briefing & JME hot-backup scheduler prototype landed (`v3.0.0`) |
| 13 | `JMM-01` | Multimodal memory: images, audio, video & documents (raw assets separated from structured memory) | P2 | ⏳ Planned |
| 14 | `JVA-01` | Real-time voice: low-latency interruptible continuous dialogue, wake-word support planned | P2 | ⏳ Planned |
| 15 | `CLOUD-V1` | Cloud accounts, credits & [OI]-compatible LLM gateway, CDK and commercial admin console (closed source) | P1 | ✅ Landed as commercial V1.0.0 (desktop already wires **Settings → Account & Credits**) |

> Priority indicates roadmap order, not risk level or schedule duration.

### Phase Focus

- **Completed Baseline (1–7 & 9, through `v3.1.0`)**: Unified mobile Expo App + Mac/Win Tauri 2 native desktop monorepo with two-way JME sync, single-toggle LAN discovery & pairing, unified desktop model management, CC Switch read-only cost dashboard, and unified Workbench. Both mobile and desktop now align on the `JAI-01` intelligence hub, dual-engine visualization (`jarvis-viz` 8 native components + `jarvis-ui` sandboxed cards), 3-state autonomous web search, and zero-key live tools; desktop further lands the pure black/white monochrome command center, daily morning briefing, SQLite Online Backup rotation, `⌥+Space` / `Alt+Space` global shortcut, cross-platform (Mac/Win) file search & HTTP 206 streaming, controlled system ops (Trash/Recycle Bin cleanup, SSRF-guarded downloads, parameterized `brew`/`winget` install), and macOS permissions guide, paired with the mobile File Manager, external player handoff, and 4-platform `v3.1.0` Release packages.
- **Cloud Commercial Baseline (`CLOUD-V1`, closed source)**: the commercial build already runs email-OTP auth, credits & ledger, CDK redemption, an [OI]-compatible gateway (weighted multi-channel dispatch + per-key USD budget circuit breaking + cache-hit pricing + virtual sub-keys) and a 6-page admin console with partner RBAC, while desktop **Settings → Account & Credits** covers sign-in, ledger, redemption and deletion.
- **Next Phase (8: `LINUX-HUB-01`)**: Optional standalone Linux Docker deployment and reverse persistent relay so multi-device workflows (office Windows + home Mac) and cellular 5G roaming remain seamless even when a desktop sleeps.
- **Long-Term Intelligence & Action Phases (10–14)**: Build on `JAI-01`'s `L0–L3` approval gating to evolve JAR's full idempotent/audited execution runtime, JCP derived cognitive profile, JPA authorized proactive assistance, JMM multimodal memory, and JVA real-time voice interaction.

### Cross-Cutting Architectural Constraints

1. JME is the single authoritative memory store (desktop built-in JME online, app local store offline with two-way sync); JKG, MCE, and JCP are derived layers with no second authoritative database.
2. JMR governs privacy, permissions, policy, and auditing uniformly; no entry point may bypass it.
3. JME v6 Schema remains frozen; any schema change or production migration requires explicit approval plus a backup and rollback plan.
4. Rule-based extraction takes precedence over LLM extraction; PII stays out of the knowledge graph by default, and credentials are never admitted.
5. Actor strings alone do not constitute identity authentication; external web pages, files, tools, and agent outputs are treated as untrusted input (with tag sanitization and SSRF guards enforced).
6. Mobile preserves Expo Go compatibility; CC Switch remains strictly read-only with `settings_config` isolated; executor exit codes trust only process `wait()` (`PB-1`).
7. Commits and pushes to the public repository must pass secret and privacy scanning gates.

### Engineering Quality Direction

Five-tier testing (unit, integration, API contract, security, end-to-end) paired with memory-specific suites (offline two-way sync, forget closure, cross-project isolation, online backup & restore); SQLite Online Backup API for consistent backups and recovery drills; gradual OpenTelemetry adoption (never logging plaintext credentials or sensitive payloads); continuous prompt-injection and automated-execution risk assessment guided by NIST AI RMF and OWASP API Security Top 10.

### Exit Criteria Between Phases

Each phase must complete design, implementation, full test suites (0 failures), independent read-only auditing (including out-of-project probes), and public-repo privacy gates—never treating "code written" as done. With `v3.1.0` landed on `main` (`158 suites / 1516 tests` on mobile, `280 passed` on desktop daemon, `29 passed` on Tauri Rust), the focus before `LINUX-HUB-01` is daily real-device stability and multi-device switching polish.
