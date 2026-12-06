# Research-B — 自主反思与记忆整理源码研究（Letta / LangMem）

> Agent B：reflection-researcher ｜ 只读源码研究 ｜ 取证日期 2026-11-12
> 本文所有结论均标注证据等级：`[源码证据]` `[实测结果]` `[项目文档]` `[架构建议]` `[未验证]` `[风险]`。
> `[源码证据]` 格式为 `GitHub URL + 文件路径:行号 + 具体标识符`；URL 中 `:行号` 等价于 GitHub 的 `#L行号`。

---

## 0. 取证方法、环境与可复现信息

### 0.1 取证通道 [实测结果]

| 通道 | 结果 |
|---|---|
| `api.github.com/repos/<r>` / `tags` / `releases/latest` / `commits/main` | 首次请求 200 成功；后续 `contents/` 请求返回 `API rate limit exceeded for 183.147.245.253`（团队共用 IP，未认证 60/h 耗尽）[实测结果] |
| **认证 GitHub API（补充取证）** | 主 Agent 后告知本机 `gh` 已登录（scopes: gist / read:org / repo），`TOKEN="$(gh auth token)"` + `curl -H "Authorization: Bearer $TOKEN"` 恢复额度；实测 `/rate_limit` → `limit=5000 remaining=4968 used=32`。token 只在 shell 变量流转，未打印、未写入任何文件/报告 [实测结果] |
| `gh api "repos/<r>/git/trees/<ref>?recursive=1"` / `contents/<path>?ref=<ref>` | 认证后 200，用于交叉验证目录结构与单文件行号（见 §0.6）[实测结果] |
| `codeload.github.com/<r>/tar.gz/refs/heads/main` | 200，可用（`curl -sS -L -o x.tgz ...` + `tar -xzf --strip-components=1`）[实测结果] |
| `raw.githubusercontent.com` | 按主 Agent 结论未使用 [项目文档] |
| `git ls-remote --heads/--tags https://github.com/letta-ai/letta.git` | 可用且快，用于列全部分支/tag [实测结果] |
| 本地源码缓存 | `<HOME>/AppData/Local/Temp/jarvisai-src/`（Git Bash 视角为 `/tmp/jarvisai-src/`，`cygpath -m` 实测映射）[实测结果] |

Windows 原生 python 与 Git Bash 的 `/tmp` 不是同一路径：`curl -o /tmp/...`（独立 argv，MSYS2 自动转换）可写，但 `python -c 'open("/tmp/...")'` 字面量读不到，须用 `cygpath -m` 得到的 Windows 绝对路径并通过 `sys.argv` 传入 [实测结果]。

### 0.2 下载/解压实测 [实测结果]

| ref | tarball 大小 | 解压文件数 | 内容 |
|---|---|---|---|
| `letta-ai/letta` `main` | 20526 B | 12 | **仅文档**：`.github/`、`AGENTS.md`、`AI_POLICY.md`、`CITATION.cff`、`CONTRIBUTING.md`、`LICENSE`、`PRIVACY.md`、`README.md`、`SECURITY.md`、`TERMS.md`。HTTP 头 `Content-Length: 20526`、`content-disposition: attachment; filename=letta-main.tar.gz`、`tar -tzf` 条目齐全，确认不是传输截断 [实测结果] |
| `letta-ai/letta` tag `0.16.8` | 8404942 B | 1155 | 完整 V1 Python server：`letta/`、`alembic/`、`compose.yaml`、`pyproject.toml`、`tests/` 等 [实测结果] |
| `letta-ai/letta` `archive` 分支 | 8407283 B | 1156 | 与 0.16.8 几乎一致（多 `AGENTS.md`），`pyproject.toml:3` 版本同为 `0.16.8` [实测结果] |
| `langchain-ai/langmem` `main` | 933932 B | 91 | `src/langmem/`、`docs/`、`tests/`、`pyproject.toml`、`uv.lock` [实测结果] |

### 0.3 版本与 SHA [实测结果]

**letta-ai/letta**
- 默认分支 `main`，HEAD `8816d3a8516893bfdc0fa14bfb1235226012e295`（pushed `2026-10-18T22:28:01Z`）[实测结果]；认证 API 复核 `default_branch=main`、`size_KB=293683`、`license=Apache-2.0`、`pushed_at=2026-10-18T22:28:04Z`，`/branches?per_page=100` 第一页 71 个分支且 `archive` 存在 [实测结果]
- `main` **当前不含任何 Python 源码**，仅 12 个文档文件 [实测结果]
- 最新 release / tag：`0.16.8`（`v0.16.8`，published `2026-05-14T17:14:24Z`），tag commit `1131535716e8a31c9a437f8695e25ac98f203a24`；tags 前六 `0.16.8, 0.16.7, 0.16.6, 0.16.5, 0.16.4, 0.16.2` [实测结果]
- `archive` 分支 SHA `56ba9c25552605eec89de8ed3dc6394b625c1993` [实测结果]
- LICENSE `Apache-2.0`（API `license.spdx_id`），`pyproject.toml:8` `license = {text = "Apache License"}`，`README.md:1` "Letta (formerly MemGPT)" [实测结果]

**langchain-ai/langmem**
- 默认分支 `main`，HEAD `8620b986af5b0c7593e6b7fbece2998690d22d15`（pushed `2026-11-03T15:25:33Z`）[实测结果]
- **无 GitHub tags**（`/tags` 返回 `[]`）、**无 GitHub Releases**（`/releases/latest` 返回 `404 Not Found`）[实测结果]
- 包版本 `0.0.30`（`pyproject.toml:3`），`requires-python = ">=3.10"` [源码证据] `https://github.com/langchain-ai/langmem/blob/main/pyproject.toml:3` — `version = "0.0.30"`
- LICENSE `MIT`，`Copyright (c) 2025 LangChain`（`LICENSE:1-3`）[源码证据] `https://github.com/langchain-ai/langmem/blob/main/LICENSE:1`

### 0.4 关键事实：Letta 源码已迁移 [源码证据] [项目文档]

- `https://github.com/letta-ai/letta/blob/main/README.md:5` — "The current source code lives in `letta-ai/letta-code`, which includes the agent harness, interactive terminal UI, App Server, channels, and the runtime used by the desktop and web apps." [项目文档]
- `https://github.com/letta-ai/letta/blob/main/README.md:38` — "The `archive` branch contains the retired Letta V1 API server. Existing tags and releases remain available for reproducibility" [项目文档]
- `https://github.com/letta-ai/letta/blob/0.16.8/README.md:9` — "This repository contains the legacy Letta server (the API server behind the Letta V1 API and SDKs). Active development has moved to the Letta Agent repo" [项目文档]
- 因此本报告对 Letta 的**源码证据全部来自 tag `0.16.8`（最新稳定版）与 `archive` 分支**，二者行号已逐项核对一致；`main` 分支不可作为源码依据 [实测结果]
- `letta-ai/letta-code`（TypeScript、当前活跃实现）**不在本次研究对象内**；§0.7 仅对其做元信息与路径级边界取证，实现正文与合规细节 [未验证] [实测结果]

### 0.5 证据 URL 约定 [项目文档]

- Letta：`https://github.com/letta-ai/letta/blob/0.16.8/<path>:<line>`（tag；archive 分支同构）
- LangMem：`https://github.com/langchain-ai/langmem/blob/main/<path>:<line>`（取证时 HEAD `8620b98`）
- 全文 `路径:行号` 均指上述 ref 下的真实文件，已通过本地 tarball 解压后逐文件核对 [实测结果]

## 0.6 认证 GitHub API 交叉验证（响应 team-lead 补充指示）[实测结果]

主 Agent 在工作期间陆续提示「main 分支仅 21K / 12 文件，源码疑似迁移」「codeload 大仓库不可靠，改用 API」，并要求核实 ① 默认分支与全部分支 ② 根目录 contents ③ 最近 tag/release 及 tarball 是否有 `letta/` ④ README 迁移说明。**结论：本次源码取证未受阻** [实测结果] —— codeload 对 `refs/tags/0.16.8`（8404942 B / 1155 文件）与 `refs/heads/archive`（8407283 B / 1156 文件）均成功（分别耗时 5m25s / 2m50s），21K 只是 `main` 分支的真实内容；langmem main 亦成功（933932 B / 91 文件）。以下为认证 API 的逐项复核（额度恢复后），全部与本地 tarball 解压结果一致 [实测结果]。

**① 默认分支与全部分支** [实测结果]
- `/repos/letta-ai/letta` → `default_branch=main`、`size_KB=293683`、`license=Apache-2.0`、`pushed=2026-10-18T22:28:04Z`
- `/branches?per_page=100` → 第一页 71 个分支，`archive_present=True`；`git ls-remote --heads` 另见大量 `caren/*`、`bump-*` 等分支 [实测结果]

**② 根目录 contents / tree** [实测结果]
- `git/trees/main?recursive=1` 的 blob 清单恰为 12 个：`.github/ISSUE_TEMPLATE/config.yml`、`.github/TRUSTED_CONTRIBUTORS`、`.github/workflows/issue-guard.yml`、`AGENTS.md`、`AI_POLICY.md`、`CITATION.cff`、`CONTRIBUTING.md`、`LICENSE`、`PRIVACY.md`、`README.md`、`SECURITY.md`、`TERMS.md` —— 与 §0.2 的 tarball 解压结果一致，**无 `letta/` 包目录** [实测结果]

**③ 最近 tag/release 及历史 release 是否含 `letta/` 源码** [实测结果] [源码证据]
- `/releases/latest` → `tag=0.16.8`（`v0.16.8`，published `2026-05-14T17:14:24Z`）；`/tags?per_page=3` → `["0.16.8","0.16.7","0.16.6"]` [实测结果]
- `git/trees/0.16.8?recursive=1` 中存在完整 `letta/` 包，sleep-time 相关 blob 共 13 个（含主 Agent 点名的两个迁移）[源码证据]：
  `alembic/versions/6fe79c0525f2_enable_sleeptime_agent_fields.py`、`alembic/versions/90bb156e71df_rename_sleeptime_agent_frequency.py`、`letta/agents/voice_sleeptime_agent.py`、`letta/groups/sleeptime_multi_agent.py`、`_v2.py`、`_v3.py`、`_v4.py`、`letta/personas/examples/sleeptime_doc_persona.txt`、`sleeptime_memory_persona.txt`、`letta/prompts/system_prompts/sleeptime_doc_ingest.py`、`sleeptime_v2.py`、`voice_sleeptime.py`、`tests/integration_test_sleeptime_agent.py`

**④ README 迁移说明** [项目文档] [源码证据]
- `contents/README.md?ref=main` 共 38 行，`:5` "The current source code lives in `letta-ai/letta-code`..."；`:36-38` "## Historical source / The `archive` branch contains the retired Letta V1 API server. Existing tags and releases remain available for reproducibility..." [源码证据] `https://github.com/letta-ai/letta/blob/main/README.md:5`、`:38`
- `https://github.com/letta-ai/letta/blob/0.16.8/README.md:9` — "This repository contains the legacy Letta server ... Active development has moved to the Letta Agent repo" [项目文档]

**两个 alembic 迁移的真实内容（字段级证据）** [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/alembic/versions/6fe79c0525f2_enable_sleeptime_agent_fields.py:23` — `def upgrade()`，Create Date `2025-04-02`：
  `:29` `op.add_column("agents", sa.Column("enable_sleeptime", sa.Boolean(), nullable=True))`、`:30` `op.alter_column("groups", "background_agents_interval", new_column_name="background_agents_frequency")` [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/alembic/versions/90bb156e71df_rename_sleeptime_agent_frequency.py:21` — `def upgrade()`，Create Date `2025-04-03`：
  `:27` `op.alter_column("groups", "background_agents_frequency", new_column_name="sleeptime_agent_frequency")` [源码证据]
- 两者 `:24-26` / `:22-24` 均 `if not settings.letta_pg_uri_no_default: return`（**SQLite 部署跳过这些字段**），即频率/开关字段只在 Postgres 路径存在 [源码证据] [风险]（对 JMR 有直接含义：后台频率字段不是内存态开关，而是持久化在 DB 的 group/agent 列上 [架构建议]）

**关键结论：执行逻辑确实存在，不只是迁移字段** [源码证据] [实测结果]
主 Agent 要求「若 0.16.8 里找不到实际执行逻辑，如实写仅见字段/迁移」。实际**找到了完整执行链**（§1.5、§1.13）：`contents/letta/groups/sleeptime_multi_agent_v4.py?ref=0.16.8` 解码后 289 行，`:24` `class SleeptimeMultiAgentV4(LettaAgentV3)`、`:132` `async def run_sleeptime_agents(...)`、`:140` `sleeptime_agent_frequency`、`:145` `turns_counter % ... == 0`、`:157` `_issue_background_task`、`:188` `safe_create_task`、`:235` 后台提示词、`:263` `sleeptime_agent.step(...)`、`:270` `RunUpdate`、`:281` 异常分支 —— 逐行与本地解压文件一致 [实测结果]。因此本报告**不写「执行逻辑 [未验证]」**，而是给出完整路径:行号 + 标识符 + 摘录 [源码证据]。

**contents 单文件行号交叉验证（认证 API 逐行对齐本地 tarball）** [实测结果]

| 文件 @ref | API 解码总行数 | 核对行号与标识符（全部吻合） |
|---|---|---|
| `letta/groups/sleeptime_multi_agent_v4.py@0.16.8` | 289 | `:24 class SleeptimeMultiAgentV4`、`:132 run_sleeptime_agents`、`:145 turns_counter % ...`、`:188 safe_create_task`、`:235 后台提示词`、`:263 sleeptime_agent.step` |
| `letta/agents/agent_loop.py@0.16.8` | 63 | `:20 AgentType.sleeptime_agent`、`:21 enable_sleeptime`、`:35 return SleeptimeMultiAgentV4`、`:58 SleeptimeMultiAgentV3` |
| `letta/schemas/block.py@0.16.8` | 209 | `:13 class BaseBlock`、`:19 value`、`:20 limit`、`:33 label`、`:36 read_only`、`:67 class Block`、`:131 DEFAULT_BLOCKS` |
| `letta/orm/block.py@0.16.8` | 115 | `:23 __tablename__ = "block"`、`:45 limit`、`:49 read_only`、`:56 version`、`:61 version_id_col` |
| `letta/constants.py@0.16.8` | 538 | `:118 BASE_MEMORY_TOOLS`、`:135 BASE_SLEEPTIME_TOOLS`、`:435 CORE_MEMORY_BLOCK_CHAR_LIMIT = 100000` |
| `src/langmem/reflection.py@main` | 474 | `:31 MemoryItem`、`:110 ReflectionExecutor`、`:273 submit`、`:308 thread_id 去重`、`:401 _process_queue` |
| `src/langmem/knowledge/extraction.py@main` | 2113 | `:185 _MEMORY_INSTRUCTIONS`、`:217 MemoryManager`、`:832 MemoryStoreManager`、`:937 _stable_id`、`:1006 ainvoke` |
| `src/langmem/knowledge/tools.py@main` | 530 | `:25 create_manage_memory_tool`、`:34 actions_permitted`、`:271 amanage_memory` |

（API base64 解码 `splitlines()` 与本地 Read 工具的总行数相差 1，仅因文件末尾换行计数方式不同，不影响任何行号定位 [实测结果]。）

**main 现状与 0.16.8 实现的明确区分（各带 ref/SHA）** [项目文档] [实测结果]
- `main` @ `8816d3a8516893bfdc0fa14bfb1235226012e295`：仅 12 个元信息/政策文档，**不可作为源码证据** [实测结果]
- tag `0.16.8` @ `1131535716e8a31c9a437f8695e25ac98f203a24`：`v0.16.8` release，含完整 `letta/` 包、四代 sleeptime 实现、两个 alembic 迁移、Block 模型与编辑工具 —— 本报告 Letta 源码证据的主 ref [实测结果]
- `archive` 分支 @ `56ba9c25552605eec89de8ed3dc6394b625c1993`：退役 V1 API server，与 0.16.8 几乎一致（1156 文件），`pyproject.toml:3` 版本同为 `0.16.8` [实测结果]
- `letta-ai/letta-code`（TypeScript 当前活跃实现）：未取证 [未验证]

**可复现的下一条命令（token 只在变量内流转，不打印/不落盘）** [架构建议]

```bash
TOKEN="$(gh auth token)"
gh api "repos/letta-ai/letta/git/trees/0.16.8?recursive=1" --jq '.tree[]|select(.type=="blob")|[.path]|select(.[0]|test("sleeptime"))|.[0]'
gh api "repos/letta-ai/letta/contents/letta/groups/sleeptime_multi_agent_v4.py?ref=0.16.8" --jq '.content' | python -c "import sys,base64; print(base64.b64decode(sys.stdin.read()).decode())"
gh api "repos/letta-ai/letta/contents/letta/schemas/block.py?ref=0.16.8" --jq '.content' | python -c "import sys,base64; print(base64.b64decode(sys.stdin.read()).decode())"
```

若需完整源码而非单文件，本次已实测可复现的整包命令（只对该仓库的 tag/分支有效，不用于大仓库）[实测结果]：

```bash
curl -sS -L --max-time 420 -o /tmp/letta_0168.tgz https://codeload.github.com/letta-ai/letta/tar.gz/refs/tags/0.16.8 && mkdir -p /tmp/letta_0168 && tar -xzf /tmp/letta_0168.tgz --strip-components=1 -C /tmp/letta_0168/
```

## 0.7 迁移目标 `letta-ai/letta-code` 的边界取证（非研究对象）[实测结果] [未验证]

license-auditor 在阶段二复核中补查了当前活跃实现仓库并建议「别只审归档 V1」；本 Agent 用认证 `gh api` 对其做**元信息与路径级边界取证**。明确边界：该仓库**不是本次研究对象**，本节只确认「它存在、许可、语言、是否仍有反思/休眠时间机制」，**不展开 12 项分析、不逐行审实现正文** [架构建议]。

**元信息** [实测结果] [源码证据]
- `/repos/letta-ai/letta-code` → `default_branch=main`、`license.spdx_id=Apache-2.0`、`language=TypeScript`、`size_KB=113543`、`stars=3821`、`created=2025-10-25T04:17:51Z`、`pushed=2026-11-12T06:55:49Z`、`description="Agents that self-improve with experience"` [实测结果]
- `/license` → `path=LICENSE`、`spdx=Apache-2.0`、`name=Apache License 2.0`（与 V1 同许可）[实测结果] [源码证据] `https://github.com/letta-ai/letta-code/blob/main/LICENSE`
- `/commits/main` → HEAD `ed08ddcb8e109f5e64076073294a832955ffc23e`（`2026-11-12T06:55:46Z`，`feat(models): adopt pi-ai 1.5.2 for OpenCode Muse (#5678)`）[实测结果]
- `git/trees/main?recursive=1` → **2874 个 blob**；根目录含 `LICENSE`、`README.md`、`package.json`、`bun.lock`、`src/`、`docs/`、`hooks/`、`python/`、`nix/` 等 [实测结果]

**当前实现仍有反思/休眠时间机制（路径级证据）** [源码证据] [实测结果]
- `https://github.com/letta-ai/letta-code/blob/main/src/cli/helpers/post-turn-reflection.ts:22` — `export async function maybeLaunchPostTurnReflection(params: {...})`；`:17-21` docstring "Evaluate reflection triggers at turn end and launch the reflection subagent if one fires. Call after the turn's transcript delta has been appended so step counts include the just-finished turn."；`:2-6` 从 `@/cli/helpers/memory-reminder` 引入 `ReflectionSettings` / `ReflectionTrigger` / `shouldFireStepCountTrigger` [源码证据]
- `https://github.com/letta-ai/letta-code/blob/main/src/cli/components/SleeptimeSelector.tsx:13` — `const DEFAULT_STEP_COUNT = "25"`；`:15-21` `FocusRow` 取值 `trigger-off` / `trigger-step-count` / `trigger-compaction` / `merge-auto` / `merge-explicit` / `merge-instructions` [源码证据]（**触发方式三态 + 合并模式三态**，与 JMR 的「频率/成本保护」及「建议与执行分离」直接对应 [架构建议]）
- `https://github.com/letta-ai/letta-code/blob/main/src/agent/reflection-runs.ts:10` — `export interface DreamCommandScope`；`:17` `requestCloudReflectionRun(...)`；`:25` `if (backend.capabilities.localMemfs) return null`（本地 memfs 与云反思两条路径）[源码证据]
- 同 tree 另有 `src/agent/reflection-runs.test.ts`、`src/backend/api/reflection-runs.ts`、`src/backend/api/reflection.ts`、`src/cli/helpers/reflection-memory-v2.ts`、`reflection-transcript.ts`、`src/agent/subagents/builtin/reflection.md` / `reflection-v2.md`、`src/cli/init-background-subagent.test.ts`、`src/agent/subagents/background-link.ts`、大量 `src/agent/memory-*.ts` [实测结果]

**结论与保留** [架构建议] [未验证]
- 当前活跃实现仍以「回合后触发反思子 agent + 步数/compaction 触发 + explicit merge」组织记忆整理，**说明 V1 的 sleep-time 概念在产品中延续，但已改为 TypeScript / CLI / subagent 形态** [架构建议] [源码证据]
- 「当前产品版是否仍按 V1 的 `SleeptimeMultiAgentV4` Python 实现」「其依赖清单 / NOTICE / TERMS / 商标条款」「reflection 实现正文、token 预算、审计字段」全部 [未验证]（本节只读了 3 个文件各前 26 行 + tree 路径，未展开实现分析）[未验证]；依赖与合规细节以 `License-Audit.md` §10 为准 [项目文档]
- 对 JMR：若后续要追当前产品形态，应单独立项研究 `letta-code`；本报告**不把它当作 Letta 12 项的证据来源** [架构建议]

---

# 一、Letta（letta-ai/letta）

## 1.1 仓库信息与分支/最新稳定版本 [实测结果]

见 §0.3。补充：`description = "Platform for stateful agents: AI with advanced memory that can learn and self-improve over time."`（API `description`）、stars 25421、created `2023-10-11` [实测结果]；`https://github.com/letta-ai/letta/blob/0.16.8/README.md:3` — "Build AI with advanced memory that can learn and self-improve over time." [项目文档]。**注意**：`main` 分支已只读文档化，追版本必须看 `letta-code` [项目文档] [风险]。

## 1.2 LICENSE 原文关键条款 [源码证据]

`https://github.com/letta-ai/letta/blob/0.16.8/LICENSE` — Apache License Version 2.0, January 2004（本地 tarball 实测 **190 行 / 10759 B**；`letta-ai_letta_0168`、`_archive`、`_letta`(main) 三份 LICENSE 行数完全一致。认证 API 解码 `main` LICENSE 同为 190 行，与 license-auditor 阶段二复核一致 [实测结果]。此前草稿误记「202 行」，已按实测修正 [实测结果]）：

| 条款 | 行号 | 要点 |
|---|---|---|
| `2. Grant of Copyright License` | `:66` | 允许复制、修改、分发、再许可、商业使用，含专利与版权授权 [源码证据] |
| `3. Grant of Patent License` | `:73` | 明确专利授予及专利诉讼终止条款（`patent` 相关）[源码证据] |
| `4. Redistribution` | `:89` | 再分发须附 LICENSE 副本、保留版权/专利/商标声明、标明修改；`NOTICE` 要求 [源码证据] |
| `5. Submission of Contributions` | `:130` | 贡献默认按 Apache-2.0 授权 [源码证据] |
| `6. Trademarks` | `:138` | 不授予商标使用 [源码证据] |
| `7. Disclaimer of Warranty` | `:143` | "AS IS"，无担保 [源码证据] |
| `8. Limitation of Liability` | `:153` | 责任限制 [源码证据] |
| `END OF TERMS AND CONDITIONS` | `:176` | 附录含样板声明 [源码证据] |

商业化结论：Apache-2.0 允许商用、修改、闭源派生，但须保留 LICENSE 副本、版权/专利/商标声明并标明修改（含专利报复条款）[架构建议]。

**与 license-auditor 口径对齐的四点澄清**（来源：`deliverables/reports/_research/License-Audit.md` §3.3）[项目文档]，并经本 Agent 用 0.16.8 源码复核：
- `https://github.com/letta-ai/letta/blob/0.16.8/TERMS.md:1-4` 是 **Terms of Service（托管服务条款，不是代码许可证）**：`:24-26` 商标限制、`:32` 责任上限 `$4.20`、`:40` 加州法、`:42` 文档源自 [Automattic legalmattic](https://github.com/Automattic/legalmattic) 的 CC Sharealike。**不得当作代码许可证写入结论** [源码证据] [项目文档]
- 0.16.8 全树**无 `NOTICE` 文件**（本地对解压目录 `Glob **/NOTICE*` 返回 `No files found`）[实测结果]；Apache-2.0 的 NOTICE 义务以仓库实际内容为准，不臆测该文件存在 [架构建议]
- 仓库内**无逐包依赖许可证清单**，依赖许可证合规性 [未验证]，不代为推断 [项目文档]
- 完整商业化合规结论以 license-auditor 文档为准 [项目文档]。本 Agent 的 Letta 源码全部来自 `refs/tags/0.16.8` 的 codeload 完整包（8404942 B / 1155 文件）与认证 `gh api` 交叉验证，`pyproject.toml:8` `license = {text = "Apache License"}` 为直接读到的原文，无需经 jsdelivr @main（该路径对 pyproject.toml 返回 404，见 License-Audit.md §3.3）[实测结果] [项目文档]

## 1.3 目录结构 [实测结果]

tag `0.16.8` 顶层（1155 文件）：`letta/`（Python 包主体）、`alembic/` + `alembic.ini`（DB 迁移）、`compose.yaml` / `dev-compose.yaml` / `development.compose.yml` / `docker-compose-vllm.yaml`（部署）、`Dockerfile`、`nginx.conf`、`conf.yaml`、`init.sql`、`db/`、`certs/`、`assets/`、`otel/`、`sandbox/`、`fern/`（API 文档生成）、`examples/`、`scripts/`、`tests/`、`pyproject.toml`、`uv.lock`、`package-lock.json`、`project.json`、若干合规/策略文档 [实测结果]。

`letta/` 关键子目录 [实测结果]：`agents/`（`agent_loop.py`、`letta_agent_v2/v3.py`、`voice_sleeptime_agent.py`）、`groups/`（`sleeptime_multi_agent*.py` v1–v4）、`orm/`（`block.py`、`block_history.py`、`agent.py`、`mixins.py`、`sqlalchemy_base.py`）、`schemas/`（`block.py`、`memory.py`、`agent.py`、`group.py`、`run.py`、`provider_trace.py`）、`services/`（`agent_manager.py`、`block_manager.py`、`block_manager_git.py`、`tool_executor/core_tool_executor.py`、`memory_repo/`、`group_manager.py`、`run_manager.py`）、`functions/function_sets/`（`base.py`、`voice.py`）、`jobs/`（`scheduler.py`、`llm_batch_job_polling.py`）、`llm_api/`、`interfaces/`、`adapters/` [实测结果]。

## 1.4 核心数据模型（表/类字段）[源码证据]

**Memory Block 的 Pydantic 模型** — `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:13` — `class BaseBlock(LettaBase, validate_assignment=True)`：

```python
value: str = Field(..., description="Value of the block.")
limit: int = Field(CORE_MEMORY_BLOCK_CHAR_LIMIT, description="Character limit of the block.")
label: Optional[str] = Field(None, description="Label of the block (e.g. 'human', 'persona') in the context window.")
read_only: bool = Field(False, description="Whether the agent has read-only access to the block.")
description: Optional[str] = Field(None, description="Description of the block.")
metadata: Optional[dict] = Field({}, description="Metadata of the block.")
```
（真实摘录 `letta/schemas/block.py:19-40`）[源码证据]

- `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:67` — `class Block(BaseBlock)`：`id`、`created_by_id`、`last_updated_by_id`、`tags: Optional[List[str]]`、`normalize_tags` 校验器 [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:117` / `:124` — `class Human(Block)`（`label="human"`）/ `class Persona(Block)`（`label="persona"`）；`:131` `DEFAULT_BLOCKS = [Human(value=""), Persona(value="")]` [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:134` — `class BlockUpdate(BaseBlock)`（limit/value/project_id/tags 均可 Optional）；`:147` `class CreateBlock(BaseBlock)`（`label: str` 必填）[源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:51` — `sanitize_value_null_bytes`：去除 `\x00` 防 PostgreSQL 编码错误；`:59` `__setattr__` 在 `value` 变更时重跑 `model_validate` [源码证据]

**落库 ORM（SQLAlchemy）** — `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block.py:20` — `class Block(OrganizationMixin, SqlalchemyBase, ...)`，`__tablename__ = "block"`：

```python
label: Mapped[str] = mapped_column(doc="the type of memory block in use, ie 'human', 'persona', 'system'")
value: Mapped[str] = mapped_column(doc="Text content of the block for the respective section of core memory.")
limit: Mapped[BigInteger] = mapped_column(Integer, default=CORE_MEMORY_BLOCK_CHAR_LIMIT, doc="Character limit of the block.")
metadata_: Mapped[Optional[dict]] = mapped_column(JSON, default={}, doc="arbitrary information related to the block.")
read_only: Mapped[bool] = mapped_column(doc="whether the agent has read-only access to the block", default=False)
```
（真实摘录 `letta/orm/block.py:39-49`）[源码证据]

- `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block.py:53-61` — `current_history_entry_id`（FK `block_history.id`）、`version: Mapped[int]`（默认 1）、`__mapper_args__ = {"version_id_col": version}`（SQLAlchemy 乐观锁）[源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block.py:65-72` — `agents` 通过 `secondary="blocks_agents"` 多对多关联（`back_populates="core_memory"`）；另有 `identities` / `groups` / `tags` 关联 [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block.py:94` — `to_pydantic()` 按 label 转 `Human` / `Persona` / `Block` [源码证据]

**变更历史表（审计/undo-redo）** — `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block_history.py:12` — `class BlockHistory(OrganizationMixin, SqlalchemyBase)`，`__tablename__ = "block_history"`：

```python
description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
label: Mapped[str] = mapped_column(String, nullable=False)
value: Mapped[str] = mapped_column(Text, nullable=False)
limit: Mapped[BigInteger] = mapped_column(BigInteger, nullable=False)
actor_type: Mapped[Optional[ActorType]] = mapped_column(String, nullable=True)
actor_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
```
（真实摘录 `letta/orm/block_history.py:28-37`）[源码证据]；`:19` 唯一索引 `("block_id","sequence_number")`、`:46` `sequence_number` 单调递增（每 block 从 1 起）[源码证据]。docstring `:13` 明确 "Stores a single historical state of a Block for undo/redo functionality." [源码证据]

**关键常量** [源码证据] `https://github.com/letta-ai/letta/blob/0.16.8/letta/constants.py`：
- `:435` `CORE_MEMORY_BLOCK_CHAR_LIMIT: int = 100000`（**Block 字符上限 10 万**）[源码证据]
- `:75` `DEFAULT_MAX_STEPS = 50`；`:78` `MIN_CONTEXT_WINDOW = 4096`；`:79` `DEFAULT_CONTEXT_WINDOW = 128000` [源码证据]
- `:83` `SUMMARIZATION_TRIGGER_MULTIPLIER = 0.9`（上下文用量 > 0.9×窗口触发摘要）[源码证据]
- `:86` `EMBEDDING_BATCH_SIZE = 200`；`:93` `MAX_EMBEDDING_DIM = 4096`；`:94` `DEFAULT_EMBEDDING_CHUNK_SIZE = 300`；`:95` `DEFAULT_EMBEDDING_DIM = 1024` [源码证据]
- `:424` `READ_ONLY_BLOCK_EDIT_ERROR`；`:246` `CORE_MEMORY_LINE_NUMBER_WARNING` [源码证据]

## 1.5 核心执行流程调用链 [源码证据]

**A. Agent 实例选择 → 是否启用 sleep-time**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/agents/agent_loop.py:19` — `AgentLoop.load(agent_state, actor)`：

```python
if agent_state.agent_type in [AgentType.letta_v1_agent, AgentType.sleeptime_agent]:
    if agent_state.enable_sleeptime:
        ...
        return SleeptimeMultiAgentV4(agent_state=agent_state, actor=actor, group=agent_state.multi_agent_group)
    return LettaAgentV3(...)
elif agent_state.enable_sleeptime and agent_state.agent_type != AgentType.voice_convo_agent:
    ...
    return SleeptimeMultiAgentV3(agent_state=agent_state, actor=actor, group=agent_state.multi_agent_group)
```
（真实摘录 `letta/agents/agent_loop.py:20-58`）[源码证据]。`enable_sleeptime=True` 但 `multi_agent_group is None` 时降级为普通 Agent 并打 warning（`:22-34`、`:45-57`）[源码证据]。

**B. 前台响应后触发后台记忆整理**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:44` — `SleeptimeMultiAgentV4.step(...)` → `:65` `super().step(...)`（前台）→ `:80` `run_ids = await self.run_sleeptime_agents(...)`；`:85` `stream(...)` 在 `:126-129` 的 `finally` 中同样调用，确保流式中断也触发 [源码证据]。

**C. 频率门控 + 增量范围**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:132` — `run_sleeptime_agents`：

```python
if self.group.sleeptime_agent_frequency is not None and self.group.sleeptime_agent_frequency > 0:
    turns_counter = await self.group_manager.bump_turns_counter_async(group_id=self.group.id, actor=self.actor)
if self.group.sleeptime_agent_frequency is None or (
    turns_counter is not None and turns_counter % self.group.sleeptime_agent_frequency == 0
):
    if not last_response_messages:
        ... return self.run_ids
    last_processed_message_id = await self.group_manager.get_last_processed_message_id_and_update_async(...)
```
（真实摘录 `sleeptime_multi_agent_v4.py:140-154`）[源码证据]。即：每 N 轮（或每轮）触发；用 `last_processed_message_id` 界定**未处理增量消息**，无新消息则跳过 [源码证据]。

**D. 后台任务落地（Run + 异步任务）**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:171` — `_issue_background_task`：创建 `Run(status=RunStatus.created, metadata={"run_type": "sleeptime_agent_send_message_async", "agent_id": ...})` → `:186` `run_manager.create_run(...)` → `:188` `safe_create_task(self._participant_agent_step(...), label=...)` → 返回 `run.id` [源码证据]。

**E. 后台 Agent 实际执行反思**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:202` — `_participant_agent_step`：拼装 `prior_messages + response_messages` 转录 → `:233-243` 注入 system-reminder → `:256` 加载 `sleeptime_agent_state` → `:257` 构造 `LettaAgentV3` → `:263` `await sleeptime_agent.step(...)` → `:270-279` 更新 `Run(status=completed, completed_at, stop_reason, metadata={"result":..., "agent_id":...})`；`:281-289` 异常时 `status=failed, metadata={"error": str(e)}` [源码证据]。

**F. 记忆写入**
`https://github.com/letta-ai/letta/blob/0.16.8/letta/services/tool_executor/core_tool_executor.py:346` — `memory_replace` → `:397` `agent_state.memory.update_block_value(label, new_value)` → `:399` `await self.agent_manager.update_memory_if_changed_async(...)` [源码证据]。
`https://github.com/letta-ai/letta/blob/0.16.8/letta/services/agent_manager.py:1747` — `update_memory_if_changed_async`：`:1762` `new_memory.compile(...)` → `:1768` `if new_memory_str not in system_message.content[0].text:` → `:1770-1779` 逐 label 比较 value，仅变化才 `block_manager.update_block_async(...)`（"update the blocks (LRW) in the DB"）[源码证据]。

## 1.6 关键实现文件（路径:行号 + 标识符 + 真实摘录）[源码证据]

1. `https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:24` — `class SleeptimeMultiAgentV4(LettaAgentV3)`；`:32` `assert group.manager_type == ManagerType.sleeptime`。摘录（`:233-242`）：

```python
message_text = (
    "<system-reminder>\n"
    "You are a sleeptime agent - a background agent that asynchronously processes conversations after they occur.\n\n"
    "IMPORTANT: You are NOT the primary agent. You are reviewing a conversation that already happened ...\n\n"
    "Your primary role is memory management. Review the conversation and use your memory tools to update any relevant memory blocks with information worth preserving. "
    "Check your memory_persona block for any additional instructions or policies.\n"
    "</system-reminder>\n\n"
    f"Messages:\n{messages_text}"
)
```

2. `https://github.com/letta-ai/letta/blob/0.16.8/letta/constants.py:118` / `:135` — `BASE_MEMORY_TOOLS`、`BASE_SLEEPTIME_TOOLS`。摘录：

```python
BASE_MEMORY_TOOLS = ["core_memory_append", "core_memory_replace", "memory", "memory_apply_patch"]
BASE_SLEEPTIME_TOOLS = [
    "memory_replace",
    "memory_insert",
    "memory_rethink",
    "memory_finish_edits",
]
BASE_VOICE_SLEEPTIME_TOOLS = ["store_memories", "rethink_user_memory", "finish_rethinking_memory"]
```
（`constants.py:118`、`:135-143`、`:147-151`）[源码证据]

3. `https://github.com/letta-ai/letta/blob/0.16.8/letta/services/tool_executor/core_tool_executor.py:319` — `core_memory_append`；`:346` `memory_replace`；`:683` `memory_insert`；`:743` `memory_rethink`；`:775` `memory_finish_edits`。摘录（`:319-326`）：

```python
async def core_memory_append(self, agent_state, actor, label: str, content: str) -> str:
    if agent_state.memory.get_block(label).read_only:
        raise ValueError(f"{READ_ONLY_BLOCK_EDIT_ERROR}")
    current_value = str(agent_state.memory.get_block(label).value)
    new_value = current_value + "\n" + str(content)
    agent_state.memory.update_block_value(label=label, value=new_value)
    await self.agent_manager.update_memory_if_changed_async(agent_id=agent_state.id, new_memory=agent_state.memory, actor=actor)
    return new_value
```

4. `https://github.com/letta-ai/letta/blob/0.16.8/letta/agents/voice_sleeptime_agent.py:30` — `class VoiceSleeptimeAgent(LettaAgent)`；`:132-148` 分派 `rethink_user_memory` / `finish_rethinking_memory` / `store_memories`（`ToolType.LETTA_VOICE_SLEEPTIME_CORE`）[源码证据]；`https://github.com/letta-ai/letta/blob/0.16.8/letta/agent.py:1618` — `ToolType.LETTA_MEMORY_CORE` 与 `ToolType.LETTA_SLEEPTIME_CORE` 分支 [源码证据]。

5. `https://github.com/letta-ai/letta/blob/0.16.8/letta/functions/function_sets/base.py:246` / `:263` / `:311` / `:391` / `:488` / `:520` — 工具定义 `core_memory_append` / `core_memory_replace` / `memory_replace` / `memory_insert` / `memory_rethink` / `memory_finish_edits`；`https://github.com/letta-ai/letta/blob/0.16.8/letta/functions/function_sets/voice.py:10` / `:49` — `rethink_user_memory` / `store_memories` [源码证据]。

6. `https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent.py:35` / `:126` — 早期 v1 实现 `sleeptime_agent_frequency: Optional[int] = None`；`https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/helpers.py:66` — `if not agent_state.enable_sleeptime:` 分组构建 [源码证据]。

## 1.7 依赖关系（必须的服务、数据库、模型）[源码证据] [实测结果]

- `https://github.com/letta-ai/letta/blob/0.16.8/pyproject.toml:10` — `requires-python = "<3.14,>=3.11"`；`:3` `version = "0.16.8"` [源码证据]
- 核心库（`:11-82`）：`sqlalchemy[asyncio]>=2.0.41`、`sqlmodel>=0.0.16`、`alembic>=1.13.3`、`pydantic>=2.10.6`、`fastapi>=0.115.6`（`server` extra）、`uvicorn==0.29.0`、`temporalio>=1.8.0`、`apscheduler>=3.11.0`、`aiomultiprocess>=0.9.1`、`llama-index>=0.12.2`、`mcp[cli]>=1.9.4` / `fastmcp>=2.12.5`、`opentelemetry-*`、`sentry-sdk`、`datadog`、`clickhouse-connect>=0.10.0` [源码证据]
- 可选数据库（`:88-98`）：`postgres`（`pgvector>=0.2.3`、`pg8000`、`psycopg2`、`asyncpg`）、`redis`、`pinecone[asyncio]`、`sqlite`（`aiosqlite`、`sqlite-vec`）[源码证据]
- 模型 provider（`:43-47`、`:63`、`:73`）：`openai[realtime]>=2.24.0`、`anthropic>=0.75.0`、`google-genai>=1.52.0`、`mistralai>=1.8.1`、`llama-index-embeddings-openai`；`compose.yaml:37-47` 环境变量 `OPENAI_API_KEY` / `GROQ_API_KEY` / `ANTHROPIC_API_KEY` / `OLLAMA_BASE_URL` / `AZURE_*` / `GEMINI_API_KEY` / `VLLM_API_BASE` [源码证据]
- 服务依赖：`compose.yaml:2-22` `letta_db`（`ankane/pgvector:v0.5.1` + `init.sql`）、`:23-58` `letta_server`（`letta/letta:latest`，`depends_on: letta_db condition: service_healthy`）、`:59-65` `letta_nginx` [源码证据]
- 结论：V1 是**重型服务端**：Postgres+pgvector 为默认主库，另可接 Redis / Pinecone / ClickHouse / Temporal / OTEL / Sentry / Datadog；LLM 需外部 API key [架构建议]

## 1.8 部署运行要求 [源码证据] [项目文档]

- `compose.yaml:30-31` 端口 `8083` / `8283`；`:65` nginx `80`；`:32-33` `env_file: .env`；`:35` `LETTA_PG_URI`；`:14` 持久卷 `./.persist/pgdata` [源码证据]
- `alembic/` + `alembic.ini`：需执行迁移初始化 schema；`init.sql` 由 pgvector 容器首次启动执行 [实测结果]
- `pyproject.toml:85` CLI 入口 `letta = "letta.main:app"`；`Dockerfile` 提供镜像构建 [源码证据]
- `README.md:13` 要求 `Node.js 22.19+` — 该要求指向**新的 Letta Code CLI**（`npm install -g @letta-ai/letta-code`），不是本 Python V1 server；V1 自身要求 Python 3.11–3.13 [项目文档] [风险]（文档混合两代产品，部署易选错）
- 最小可运行：`docker compose up`（pgvector + server + nginx）+ 至少一个 LLM provider key [架构建议]

## 1.9 性能与资源消耗（LLM 调用次数 / token / 并发 / 后台任务）[源码证据] [未验证]

- **LLM 步数上限**：`constants.py:75` `DEFAULT_MAX_STEPS = 50`（单次 agent step 最多 50 步循环，每步可含 1 次 LLM 调用）[源码证据]
- **上下文与摘要触发**：`constants.py:79` `DEFAULT_CONTEXT_WINDOW = 128000`；`:83` `SUMMARIZATION_TRIGGER_MULTIPLIER = 0.9`（step 用量 > 0.9×窗口触发摘要，避免 "too many tokens in prompt"）[源码证据]
- **Embedding**：`constants.py:86` `EMBEDDING_BATCH_SIZE = 200`、`:95` `DEFAULT_EMBEDDING_DIM = 1024`、`:93` `MAX_EMBEDDING_DIM = 4096`、`:94` `DEFAULT_EMBEDDING_CHUNK_SIZE = 300` [源码证据]
- **sleep-time 频率**：`sleeptime_multi_agent_v4.py:140-145` `sleeptime_agent_frequency`（每 N 轮才触发一次后台 agent），且 `:148-150` 无新消息即跳过；`:152` `last_processed_message_id` 保证增量处理不重复 [源码证据]。这是最直接的成本/频率控制点 [架构建议]
- **后台任务与并发**：`:157` 对每个 `sleeptime_agent_id` 发一个 `_issue_background_task`；`:188` `safe_create_task(...)`（`letta.utils`）；`Run` 对象贯穿状态机（`created → running → completed/failed`）；`BillingContext`（`schemas/provider_trace.py`，`:39-41`、`:60`、`:136`、`:176`、`:195`）保留请求计费上下文给后续 sleeptime 运行 [源码证据]
- **并发库**：`temporalio`、`apscheduler`、`aiomultiprocess`（`pyproject.toml:59-63`）；`jobs/scheduler.py`、`jobs/llm_batch_job_polling.py` [源码证据]
- **token 硬上限 / 单次 sleeptime 的精确 token 数 / 金额预算**：源码中未找到统一常量 [未验证]。`BillingContext` 存在但不等于内置预算熔断 [架构建议]

## 1.10 限制与已知问题 [源码证据] [项目文档] [风险]

- `main` 分支无源码、V1 已退役、活跃开发迁移至 `letta-code`；V1 仅用于复现 [项目文档] `https://github.com/letta-ai/letta/blob/main/README.md:38`；[风险] 继续基于 V1 开发将失去上游维护 [架构建议]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/services/tool_executor/core_tool_executor.py:775` — `memory_finish_edits` **是空实现**（`return None`），`BASE_SLEEPTIME_TOOLS` 里的这个工具无实际逻辑 [源码证据] [风险]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/constants.py:116` — `DEPRECATED_LETTA_TOOLS = ["archival_memory_insert", "archival_memory_search"]`；`:123-125` 注释 "leaving these ones out ... Can have these reserved for sleep-time" [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/schemas/block.py:103` — `BlockResponse.read_only` 标注 `deprecated=True`；`:94-104` 多个模板字段同样 Deprecated [源码证据]
- `https://github.com/letta-ai/letta/blob/0.16.8/letta/orm/block_history.py:23-24` — 两处 TODO（ORM id 生成迁移未统一）[源码证据]
- `sleeptime_multi_agent_v4.py:182` — `# is this right?` 注释（`run_type` 命名未定）；`:226-227` `except Exception: pass` 静默吞掉 prior_messages 拉取失败 [源码证据] [风险]
- `README.md:13` 与 V1 Python 部署要求混写（Node 22.19+ 属新产品）[项目文档] [风险]
- 本次未运行任何 Letta 服务、未连库、未跑 pytest [未验证]

## 1.11 二次开发难度 [架构建议]

高 [架构建议]。依据：1155 文件、`SQLAlchemy 2.0 async` + `alembic` + `pgvector`、多代并存（`sleeptime_multi_agent.py` / `_v2` / `_v3` / `_v4`、`LettaAgentV2/V3`）、`temporalio` / `apscheduler` / `fastmcp` / OTEL / ClickHouse 等外部系统集成、多 agent group 与 billing context 耦合 [源码证据]。仅抽取「sleep-time 编排 + Block 权限/历史」的算法思想成本低，但要替换或嵌入现有系统成本高 [架构建议]。

## 1.12 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

- **整体不建议复用**（引入 Postgres/pgvector/FastAPI/多 agent group 等价第二套完整记忆系统，违反 JME 约束；且 V1 已退役）[架构建议] [风险]
- **概念强烈建议借鉴**：后台异步反思编排（频率门控 + 增量范围 + Run 状态机 + 失败原因记录）、`read_only` 写入权限、`version` 乐观锁 + `block_history` 版本链、`update_memory_if_changed_async` 只写变化 [架构建议] [源码证据]
- 详见文末 §3 总表 [项目文档]

## 1.13 【重点核查】sleep-time compute 的真实结论 [源码证据] [实测结果]

**结论：该能力确实存在于 `letta-ai/letta` 仓库源码中，不是仅在论文/博客/服务端企业版。** [源码证据]

证据链（均在 tag `0.16.8` 与 `archive` 分支实测核对，行号一致）：

| 环节 | 证据 |
|---|---|
| 开关 | `https://github.com/letta-ai/letta/blob/0.16.8/letta/agents/agent_loop.py:21` — `if agent_state.enable_sleeptime:` → `SleeptimeMultiAgentV4` [源码证据] |
| 实现类 | `https://github.com/letta-ai/letta/blob/0.16.8/letta/groups/sleeptime_multi_agent_v4.py:24` — `class SleeptimeMultiAgentV4(LettaAgentV3)`；另有 v1/v2/v3 四代实现 [源码证据] |
| 频率门控 | `sleeptime_multi_agent_v4.py:140-145` — `sleeptime_agent_frequency` + `turns_counter % frequency == 0` [源码证据] |
| 增量范围 | `sleeptime_multi_agent_v4.py:152` — `get_last_processed_message_id_and_update_async` [源码证据] |
| 后台任务 | `sleeptime_multi_agent_v4.py:171-199` — `_issue_background_task` → `Run` + `safe_create_task` [源码证据] |
| 后台 Agent 提示词 | `sleeptime_multi_agent_v4.py:235` — "You are a sleeptime agent - a background agent that asynchronously processes conversations after they occur." + `:239` "Your primary role is memory management. Review the conversation and use your memory tools to update any relevant memory blocks" [源码证据] |
| 工具集 | `https://github.com/letta-ai/letta/blob/0.16.8/letta/constants.py:135-143` — `BASE_SLEEPTIME_TOOLS = ["memory_replace","memory_insert","memory_rethink","memory_finish_edits"]`；`:147-151` voice 版 `["store_memories","rethink_user_memory","finish_rethinking_memory"]` [源码证据] |
| 语音版 | `https://github.com/letta-ai/letta/blob/0.16.8/letta/agents/voice_sleeptime_agent.py:132-148` — `rethink_user_memory` / `finish_rethinking_memory` / `store_memories` 分派 [源码证据] |
| 数据库字段（迁移） | `https://github.com/letta-ai/letta/blob/0.16.8/alembic/versions/6fe79c0525f2_enable_sleeptime_agent_fields.py:29` — `op.add_column("agents", sa.Column("enable_sleeptime", sa.Boolean(), nullable=True))`、`:30` `background_agents_interval → background_agents_frequency`；`https://github.com/letta-ai/letta/blob/0.16.8/alembic/versions/90bb156e71df_rename_sleeptime_agent_frequency.py:27` — `→ sleeptime_agent_frequency`。两者 `:24-26` / `:22-24` 在 SQLite 下 `return`（跳过），字段只在 Postgres 路径生效 [源码证据] [风险] |
| persona / 系统提示 / 集成测试 | `git/trees/0.16.8?recursive=1` 另见 `letta/personas/examples/sleeptime_doc_persona.txt`、`sleeptime_memory_persona.txt`、`letta/prompts/system_prompts/sleeptime_doc_ingest.py`、`sleeptime_v2.py`、`voice_sleeptime.py`、`tests/integration_test_sleeptime_agent.py`（存在性经认证 API 复核，正文未逐行取证）[实测结果] [未验证] |

认证 API 已用 `git/trees/0.16.8?recursive=1` 与 `contents/<path>?ref=0.16.8` 对上述实现逐行复核，见 §0.6 [实测结果]。**因此这里不是「仅见数据库字段/迁移」**：`0.16.8` 里同时存在字段迁移、四代执行实现（v1–v4）、voice 版、persona/系统提示与集成测试 [源码证据] [实测结果]。

**但必须同时说明三条限定** [实测结果] [项目文档]：
1. 该实现位于 **V1 Python server**（tag 0.16.8 / `archive` 分支）；**`main` 分支当前不含此源码**（仅文档）[实测结果]。
2. README 明确活跃开发已迁至 `letta-ai/letta-code`（TypeScript）。§0.7 已用认证 API 对其做边界取证：该仓库存在（Apache-2.0 / TypeScript / main HEAD `ed08ddcb8e109f5e64076073294a832955ffc23e` / 2874 blob），且仍有 `post-turn-reflection.ts:22` `maybeLaunchPostTurnReflection`（回合后步数触发）、`SleeptimeSelector.tsx:13-21`（`trigger-off` / `trigger-step-count` / `trigger-compaction` + `merge-auto` / `merge-explicit` / `merge-instructions`）、`reflection-runs.ts:10` `DreamCommandScope` 等反思机制 [源码证据] [实测结果]；但**其实现正文、是否仍按 V1 的 Python `SleeptimeMultiAgentV4` 组织、token 预算与审计字段**均 [未验证]，因此「当前产品版 sleep-time 是否仍按此实现」[未验证] [项目文档]
3. `billing_context` / `cloud-api` / "Letta Cloud" 字样（`sleeptime_multi_agent_v4.py:39-41`、`README.md:25`）说明部分链路面向云端计费，但**核心编排逻辑在本仓库源码内，不依赖企业版二进制** [源码证据] [项目文档]。

## 1.14 Memory Blocks 真实结构 [源码证据]

| 维度 | 真实结构 |
|---|---|
| 块字段 | `value: str`（正文）、`limit: int`（字符上限）、`label`（如 `human` / `persona` / `system`）、`read_only: bool`、`description`、`metadata: dict`、`hidden`、`tags: List[str]`、`is_template` 系列；`schemas/block.py:13-40`、`:67-85`；ORM `orm/block.py:35-50` [源码证据] |
| 大小上限 | `CORE_MEMORY_BLOCK_CHAR_LIMIT = 100000`（10 万字符），`constants.py:435`；Pydantic `limit` 默认值与 ORM 列默认值均取该常量 [源码证据] |
| 可写标签 / 权限 | `read_only`（`orm/block.py:49`、`schemas/block.py:36`）默认为 `False`；`read_only=True` 时所有编辑工具在入口抛 `ValueError(READ_ONLY_BLOCK_EDIT_ERROR)`（`core_tool_executor.py:320`、`:336`、`:354`、`:691`、`:744`）[源码证据]。`label` 决定"可寻址的块"，`Human`/`Persona` 固定 label，`DEFAULT_BLOCKS` 为两块空值 [源码证据] |
| 编辑工具 | `BASE_MEMORY_TOOLS = ["core_memory_append","core_memory_replace","memory","memory_apply_patch"]`（`constants.py:118`）；v2/v3 `["memory_replace","memory_insert"]`（`:120-131`）；sleep-time 专用 `["memory_replace","memory_insert","memory_rethink","memory_finish_edits"]`（`:135-143`）[源码证据] |
| 校验 | `memory_replace`：禁止行号前缀/warning banner、要求 `old_string` **在块内唯一**（0 次抛错、>1 次抛错并列出所在行）`core_tool_executor.py:357-391`；`memory_insert`：校验 `insert_line ∈ [0, n_lines]`（`:712-720`）；`memory_apply_patch`：unified-diff 多块 Add/Delete/Update/Move（`:403-415`）[源码证据] |
| 版本/历史 | ORM `version` 乐观锁（`orm/block.py:56-61`）+ `block_history` 快照表（label/value/limit/metadata_/actor_type/actor_id/sequence_number，`orm/block_history.py:15-48`），支持 undo/redo [源码证据] |
| 落库 | `__tablename__ = "block"`，`agents` 经 `blocks_agents` 多对多挂载（`orm/block.py:23`、`:65-72`）[源码证据] |

## 1.15 长期记忆更新 / Agent 自我改进 / 权限校验 [源码证据] [项目文档]

- **长期记忆更新机制**：`memory_rethink`（整块重写，`core_tool_executor.py:743-773`，块不存在则先 `Block(label=label, value=new_memory)` 创建）与 `memory_replace`（精确子串替换）是主力；所有写入统一走 `update_memory_if_changed_async`（`agent_manager.py:1747-1779`）只写变化并重建 system prompt [源码证据]。另有 `archival_memory_*` / `passage_manager.insert_passage`（`core_tool_executor.py:310`）走向量库长期归档 [源码证据]。
- **Agent 自我改进**：`README.md:3` "learn and self-improve over time" 是产品定位语 [项目文档]；V1 源码内可验证的机制是 **sleep-time 后台 agent 复盘对话并改写 memory blocks**（§1.13），加上 prompt 随 block 变化重建 [源码证据]。README `:20` 提到 "skills and subagents ... continual learning" 属 `letta-code` 新实现，本仓库**未取证** [未验证]。
- **写入权限/校验控制**：`read_only` 块级开关（§1.14）、`validate_assignment=True` + `value` 变更重校验（`schemas/block.py:13`、`:59-64`）、null byte 清洗（`:51-57`）、工具级参数校验（唯一性/行范围/行号前缀）、ORM `version` 乐观锁、`actor: User` 贯穿全部 service 调用 [源码证据]。
- **缺口**：V1 的 sleep-time agent 是**直接改写** memory blocks，没有「建议→人工/策略审批→执行」两段式，也没有任务级 token/金额预算与失败原因审计表（只有 `Run.metadata` 的 result/error）[源码证据] [风险]。这三点正是 JME 已有、JMR 必须补的（见 §3.4）[架构建议]。

---

# 二、LangMem（langchain-ai/langmem）

## 2.1 仓库信息与分支/最新稳定版本 [实测结果]

见 §0.3：`main` @ `8620b98`（2026-11-03），包版本 `0.0.30`（`pyproject.toml:3`），无 GitHub tags / Releases [实测结果]。`pyproject.toml:4` `description = "Prebuilt utilities for memory management and retrieval."` [源码证据]。`README.md:14-15` 明确两条产品线：hot path 工具 / background memory manager [项目文档]。

## 2.2 LICENSE 原文关键条款 [源码证据]

`https://github.com/langchain-ai/langmem/blob/main/LICENSE:1-21` — MIT License，`Copyright (c) 2025 LangChain`：

```text
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software ... to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies ... subject to the following conditions:
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND ...
```
（真实摘录 `LICENSE:5-21`）[源码证据]。唯一义务：保留版权与许可声明；无专利授予/商标条款；商用、闭源派生、修改均允许 [架构建议]。

## 2.3 目录结构 [实测结果]

`src/langmem/`（24 个 .py）：`__init__.py`、`reflection.py`、`knowledge/`（`extraction.py`、`tools.py`）、`short_term/summarization.py`、`prompts/`（`optimization.py`、`gradient.py`、`metaprompt.py`、`prompt.py`、`stateful.py`、`stateless.py`、`types.py`、`utils.py`、`_layers.py`）、`graphs/`（`semantic.py`、`prompts.py`、`auth.py`）、`graph_rag.py`、`utils.py`、`errors.py` [实测结果]。另有 `docs/`、`examples/`、`tests/`、`langgraph.json`、`pyproject.toml`、`uv.lock`、`Makefile` [实测结果]。

## 2.4 核心数据模型（表/类字段）[源码证据]

- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:31` — `class MemoryItem(TypedDict)`：`namespace: list[str]`、`key: str`、`value: dict[str, Any]`、`created_at`、`updated_at`、`score: Optional[float]`（"Items are used to store cross-thread memories"）[源码证据]
- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:86` — `class Memory(BaseModel)`：`content: str = Field(..., description="The memory as a well-written, standalone episode/fact/note/preference/etc.")`；`:73` `class SummarizeThread(BaseModel)`：`title: str`、`summary: str`；`:78` `class ExtractedMemory(NamedTuple)`：`id: str`、`content: BaseModel` [源码证据]
- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:64` — `class MessagesState(TypedDict)`（`messages`）；`:68` `class MemoryState(MessagesState)`（`existing`、`max_steps`） [源码证据]
- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:818` — `class MemoryPhase(TypedDict, total=False)`：`instructions`、`include_messages`、`enable_inserts`、`enable_deletes`；`:825` `class MemoryStoreManagerInput(TypedDict)`：`messages`、`max_steps` [源码证据]
- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:389` — `class PendingTask(NamedTuple)`：`thread_id`、`payload`、`after_seconds`、`submit_time`、`future`、`cancel_event`、`config` [源码证据]
- `https://github.com/langchain-ai/langmem/blob/main/src/langmem/short_term/summarization.py:53` — `class RunningSummary`（`summary`、`summarized_message_ids`）；`:70` `class SummarizationResult`；`:83` `class PreprocessedMessages`（`n_tokens_to_summarize`、`max_tokens_to_summarize`、`total_summarized_messages`）[源码证据]
- 存储实体不是自建表，而是 **LangGraph `BaseStore` 的 `Item`**（`namespace`, `key`, `value`, `created_at`, `updated_at`, `score`）；`extraction.py:44` `class Item(BaseItem)` / `:54` `class SearchItem(BaseSearchItem)` 仅做 value 的 Pydantic 序列化适配 [源码证据]

## 2.5 核心执行流程调用链 [源码证据]

**A. 后台反思调度**
`https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:110` — `ReflectionExecutor(reflector, namespace, ...)` 工厂：`:133` `isinstance(reflector, str)` → `RemoteReflectionExecutor`（远程 graph 名）；`:140` 否则 → `LocalReflectionExecutor(reflector, store)` [源码证据]。

`https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:273` — `LocalReflectionExecutor.submit(payload, config, after_seconds, thread_id)` → `:308-312` **同 `thread_id` 的新任务取消 pending 旧任务** → `:314-328` 构造 `PendingTask` 并 `self._task_queue.put((time.time() + after_seconds, task))` → `:401` `_process_queue`（独立 `threading.Thread`，`:264-270`）→ `:404` `PriorityQueue.get(timeout=1)` → `:409-413` 未到执行时间则 `sleep` 后重新入队 → `:436` `self._reflector.invoke(task.payload)` [源码证据]。

`https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:161` — `RemoteReflectionExecutor.submit`：`:182-195` `self._client.runs.create(..., assistant_id=self._assistant_id, input=payload, config={"configurable":{"thread_id":...,"namespace":...}}, multitask_strategy="rollback", after_seconds=after_seconds, if_not_exists="create")` [源码证据]。

**B. 记忆提取与整合（MemoryManager）**
`https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:217` — `class MemoryManager(Runnable[MemoryState, list[ExtractedMemory]])`：`:237` `ainvoke` / `:341` `invoke`：读 `messages` + `existing` → `:253` `create_extractor(model, tools=schemas, enable_inserts, enable_updates, enable_deletes, existing_schema_policy=False)`（trustcall）→ `:266` 循环 `max_steps`：`:276` `extractor.ainvoke(payload)` → `:279-289` 按 `json_doc_id` / `RemoveDoc` / `Done` 归并 `results` → `:291-293` **未被更新的 existing 记忆原样保留** → `:314-334` 把 "Memory {rid} {action}." 作为 tool message 回灌，进入下一轮 [源码证据]。`:510` `_filter_response` 处理 RemoveDoc 的保留/丢弃 [源码证据]。

**C. 落库（MemoryStoreManager）**
`https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:832` — `class MemoryStoreManager`：`:1006` `ainvoke`：
1. `:1015-1037` 召回：`query_gen`（可选 LLM 生成查询）或 `utils.get_dialated_windows`（时间窗扩散查询）→ `store.asearch(namespace, query, limit=query_limit)`
2. `:1039` `self._sort_results(...)` 按 `score` 降序取前 `query_limit`（默认 5，`:847`）
3. `:1040-1063` 无记忆且配置 `default_factory` 时写入 `key="default"` 的默认记忆
4. `:1073-1080` `self.memory_manager.ainvoke({"messages":..., "existing": store_based, "max_steps":...})`
5. `:1081` `self._apply_manager_output(...)` 把提取结果映射回 store 条目（`:941-975`，按 `_stable_id` 合并，`RemoveDoc` 记入 `removed_ids`）
6. `:1087-1100` 依次执行 `phases`（多阶段反思）
7. `:1103-1135` `final_puts`（**仅当 `kind`/`content` 变化才生成**）与 `final_deletes` → `asyncio.gather(store.aput(...) / store.adelete(...))` [源码证据]

`https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:937` — `_stable_id(item)`：`uuid.uuid5(uuid.NAMESPACE_DNS, str((*item.namespace, item.key))).hex`（**稳定幂等 ID**）[源码证据]。

**D. Agent 交互**
`https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/tools.py:25` — `create_manage_memory_tool`（hot path）：`amanage_memory` / `manage_memory` 按 `action ∈ actions_permitted`（默认 `("create","update","delete")`）调 `store.aput/adelete/put/delete`（`:271-337`）[源码证据]；`:362` `create_search_memory_tool`（`query/limit/offset/filter`）[源码证据]。`__init__.py:1-27` 导出 `create_memory_manager`、`create_memory_store_manager`、`create_manage_memory_tool`、`create_search_memory_tool`、`create_thread_extractor`、`create_memory_searcher`、`ReflectionExecutor`、`create_prompt_optimizer` 等 [源码证据]。

## 2.6 关键实现文件（路径:行号 + 标识符 + 真实摘录）[源码证据]

1. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:185` — `_MEMORY_INSTRUCTIONS`（长期记忆管理器系统提示，三步反思）。摘录：

```python
_MEMORY_INSTRUCTIONS = """You are a long-term memory manager maintaining a core store of semantic, procedural, and episodic memory. ...
1. **Extract & Contextualize**
   - Identify essential facts, relationships, preferences, reasoning procedures, and context
   - Caveat uncertain or suppositional information with confidence levels (p(x)) and reasoning
2. **Compare & Update**
   - Attend to novel information that deviates from existing memories and expectations.
   - Consolidate and compress redundant memories to maintain information-density; strengthen based on reliability and recency
   - Remove incorrect or redundant memories while maintaining internal consistency
3. **Synthesize & Reason**
   - What can you conclude about the user, agent ("I"), or environment using deduction, induction, and abduction?
"""
```
（`extraction.py:185-206`，节选）[源码证据]

2. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:217` — `class MemoryManager`；`:253-260` 摘录：

```python
extractor = create_extractor(
    self.model,
    tools=list(self.schemas),
    enable_inserts=self.enable_inserts,
    enable_updates=self.enable_updates,
    enable_deletes=self.enable_deletes,
    existing_schema_policy=False,
)
```

3. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:536` — `create_memory_manager(model, *, schemas=(Memory,), instructions=_MEMORY_INSTRUCTIONS, enable_inserts=True, enable_updates=True, enable_deletes=False)`；`:1666` `create_memory_store_manager(..., query_limit=5, namespace=("memories","{langgraph_user_id}"), phases=None)` [源码证据]

4. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:110` — `ReflectionExecutor`；`:273` `LocalReflectionExecutor.submit`；`:401` `_process_queue`。摘录（`:308-312`）：

```python
if thread_id in self._pending_tasks:
    existing = self._pending_tasks.get(thread_id)
    if existing:
        existing.cancel_event.set()
        existing.future.cancel()
```

5. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/tools.py:25` — `create_manage_memory_tool`；摘录（`:34-36`）：

```python
actions_permitted: typing.Optional[
    tuple[typing.Literal["create", "update", "delete"], ...]
] = ("create", "update", "delete"),
```
另 `:278-291` 校验：action 不在白名单抛错；`create` 不得带 `id`；`update`/`delete` 必须带 `id` [源码证据]。

6. `https://github.com/langchain-ai/langmem/blob/main/src/langmem/prompts/optimization.py:23` — `KINDS = Literal["gradient","metaprompt","prompt_memory"]`；`:27` `create_prompt_optimizer`；`:106` "The gradient optimizer uses reflection to propose improvements"；`:242-245` LLM 调用次数说明 [源码证据]。

## 2.7 依赖关系（必须的服务、数据库、模型）[源码证据]

`https://github.com/langchain-ai/langmem/blob/main/pyproject.toml:8-17` — 运行依赖：

```toml
dependencies = [
    "langchain>=0.3.15", "langchain-core>=0.3.46", "langchain-openai>=0.3.1",
    "trustcall>=0.0.39", "langgraph>=0.6.0,<2", "langchain-anthropic>=0.3.3",
    "langsmith>=0.3.8", "langgraph-checkpoint>=2.0.12",
]
```
[源码证据]。`:6` `requires-python = ">=3.10"`；`:19-24` hatchling 构建；`:26-37` dev 组含 `langgraph-cli[inmem]`、`pytest` 等 [源码证据]。

- **模型**：`init_chat_model(...)`（`extraction.py:229`、`:779`、`:855`），示例用 `anthropic:claude-3-5-sonnet-latest`、`openai:gpt-4o-mini`；embedding 示例 `openai:text-embedding-3-small`（`InMemoryStore(index={"dims":1536,...})`，`extraction.py:741-745`）[源码证据]
- **存储**：`langgraph.store.base.BaseStore`（`InMemoryStore` / Postgres store 等由 LangGraph 提供），`reflection.py:18`；远程模式额外依赖 `langgraph_sdk`（`reflection.py:19`）与 LangGraph Platform 服务 [源码证据]
- **核心第三方**：`trustcall.create_extractor`（JSON patch 式结构化抽取/更新，`extraction.py:25`、`:161`、`:253`、`:357`）[源码证据]
- 结论：无自建数据库；**强绑定 LangChain / LangGraph 运行时**，模型为外部 LLM API [架构建议]

## 2.8 部署运行要求 [源码证据] [项目文档]

- 作为库 `pip install langmem` 或 `uv` 安装（`pyproject.toml`）；`langgraph.json`、`langgraph-cli[inmem]` 表明可按 LangGraph 应用部署（`langgraph dev` / Platform）[源码证据]
- `LocalReflectionExecutor` 只需进程内 `BaseStore`（`InMemoryStore`），无需服务 [源码证据] `https://github.com/langchain-ai/langmem/blob/main/src/langmem/reflection.py:254-270`
- `RemoteReflectionExecutor` 需 LangGraph Platform / `get_client(url=...)`（`reflection.py:19`、`:157-158`、`:182`）[源码证据]
- `README.md:95-96` 提供 Hot Path Quickstart 与 Background Quickstart 两套接入文档 [项目文档]
- 需至少一个 LLM provider（示例 OpenAI / Anthropic）；语义检索需 embedding 模型与带 `index` 的 store [源码证据]

## 2.9 性能与资源消耗（LLM 调用次数 / token / 并发 / 后台任务）[源码证据] [未验证]

- **LLM 调用次数（可量化部分）**：`MemoryManager` 默认 `max_steps=1`（`extraction.py:244-245`、`:348-349`），每步 1 次 trustcall extractor 调用；`max_steps>1` 时第 2 步起追加 `Done` 工具（`extraction.py:267-275`、`:370-378`）[源码证据]。`MemoryStoreManager` 另可启用 `query_model` 生成检索查询（`:892-895`）与 `phases` 多阶段（`:1087-1100`），每个 phase 一次 `create_memory_manager` 调用链 [源码证据]
- **Prompt 优化器**：`https://github.com/langchain-ai/langmem/blob/main/src/langmem/prompts/optimization.py:242` — `metaprompt: 1-5 LLM calls (configurable)`；`:245` — `gradient: 2-10 LLM calls (configurable)` [源码证据]
- **召回上限**：`query_limit: int = 5`（`extraction.py:847`、`:1677`）；`_sort_results` 按 `score` 截断（`:991-1004`）[源码证据]
- **短期摘要触发**：`short_term/summarization.py:106-117` — `max_tokens` / `max_tokens_before_summary` / `max_summary_tokens`，`:14` 用 `count_tokens_approximately` + `trim_messages`；`RunningSummary.summarized_message_ids` 避免重复摘要（`:63`）[源码证据]
- **后台任务**：`LocalReflectionExecutor` 单 `threading.Thread(daemon=False)` + `queue.PriorityQueue`，`after_seconds` 延迟执行，同 `thread_id` 去重取消（`reflection.py:264-270`、`:308-328`、`:401-471`）；`RemoteReflectionExecutor` 用 `ContextThreadPoolExecutor`（`:159`）与 `after_seconds`（`:193`）[源码证据]
- **token 硬上限 / 金额预算 / 频率限制**：源码中未找到内置 token 预算、金额上限或最小触发间隔常量（只有 `after_seconds` 单次延迟与 `query_limit` 召回量）[未验证] [风险]
- 并发：`asyncio.gather` 用于 `store.asearch` / `store.aput` / `store.adelete`（`extraction.py:1022`、`:1132`）[源码证据]

## 2.10 限制与已知问题 [源码证据] [风险] [实测结果]

- **无 GitHub tags / Releases**（`/tags` → `[]`，`/releases/latest` → 404），版本只能靠 PyPI `0.0.30` 与 `main` HEAD 定位 [实测结果] [风险]
- **强绑定 LangGraph Platform**：`RemoteReflectionExecutor` 依赖 `langgraph_sdk.get_client` / `runs.create` / `store.search_items`，`multitask_strategy="rollback"`（`reflection.py:157-158`、`:182-195`、`:214`、`:235`）；脱离该运行时只能用本地模式 [源码证据] [风险]
- **无审批、无审计**：`create_manage_memory_tool` 让 Agent 在 hot path 直接 `create/update/delete`（`tools.py:271-337`），无 proposal/approval 两段式；`MemoryStoreManager` 直接 `store.aput/adelete`（`extraction.py:1132-1135`）[源码证据] [风险]
- **删除默认关闭**：`MemoryManager(enable_deletes=False)`（`extraction.py:226`、`:544`）、`create_memory_store_manager(enable_deletes=False)`（`:1675`）——默认不删已有记忆，与「保留原始」一致 [源码证据]
- **文档与实现可能有落差**：`create_memory_store_manager` docstring `:1684` 声称 "maintains a versioned history of all changes"，但 `ainvoke` 实现只产出 `final_puts` / `final_deletes` 并就地 `aput/adelete`，未见版本历史表或快照逻辑 [源码证据] [风险]（以代码为准，勿照抄该句）
- **本地队列不持久**：`LocalReflectionExecutor` 的 `PriorityQueue` 在进程内、非持久，进程重启即丢未执行任务（`reflection.py:264`、`:401`）[源码证据] [风险]
- `memory_finish_edits` 类比问题不适用本库；`extraction.py:1684` 的夸大描述是主要文档风险 [风险]
- 本次未安装依赖、未运行示例、未跑 pytest [未验证]

## 2.11 二次开发难度 [架构建议]

中低 [架构建议]。依据：纯 Python 库、91 文件、24 个 .py，核心 API 是若干工厂函数 + `Runnable`，无数据库迁移、无服务编排；算法与提示词可读性强 [源码证据] [实测结果]。难点在于 `trustcall` 的 JSON patch 语义、LangGraph `BaseStore`/`Runtime`/`CONFIG_KEY_RUNTIME` 注入机制（`reflection.py:14-20`、`:428-436`）、以及远程模式对 Platform 的依赖 [源码证据] [架构建议]。

## 2.12 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

- **作为首要算法参考**：`_MEMORY_INSTRUCTIONS` 三步反思、`enable_inserts/updates/deletes` 三态判定、`_stable_id` 幂等 ID、`phases` 多阶段、`query_limit=5`、`after_seconds` + `thread_id` 去重、仅变化才 put —— 都是可直接移植的**算法/数据结构**，不引入第二套存储 [架构建议] [源码证据]
- **整体不作为运行时复用**：`BaseStore` / namespace / LangGraph Platform / `langgraph_sdk` 与 JME 的 SQLite+FTS5+Qdrant 栈不兼容，且会绕过统一记忆管理层 [架构建议] [风险]
- 详见 §3 [项目文档]

## 2.13 专项：提取 / 更新策略 / 反思 / 工具 / Store 集成 / 后台触发 [源码证据]

| 关注点 | 真实实现 |
|---|---|
| **长期记忆提取（函数/提示）** | `create_thread_extractor`（`extraction.py:113-182`）：`create_extractor(model, tools=[schema], tool_choice="any")` + `ChatPromptTemplate`，默认 `instructions="You are tasked with summarizing the following conversation."`，默认 schema `SummarizeThread(title,summary)`；`create_memory_manager` / `MemoryManager` 用 `_MEMORY_INSTRUCTIONS`（`:185-206`）从对话抽取 `Memory(content)` 或自定义 Pydantic schema [源码证据] |
| **记忆更新策略（新增/合并/覆盖判定）** | 判定**完全由 LLM 提示 + trustcall 工具开关驱动**，不是硬编码规则：`_MEMORY_INSTRUCTIONS` 要求 "Compare & Update — Consolidate and compress redundant memories ... Remove incorrect or redundant memories"（`:194-197`）；`_prepare_messages` 追加 "If an existing memory is incorrect or outdated, update it based on the new information. All operations must be done in single parallel multi-tool call. Avoid duplicate extractions."（`:472-475`）[源码证据]。三态开关 `enable_inserts=True, enable_updates=True, enable_deletes=False`（`:224-226`、`:542-544`）[源码证据]。代码侧合并规则：`results` 按 `json_doc_id` 覆盖（`:283-289`）、**未被更新的 existing 原样保留**（`:291-293`、`:397-399`）、`RemoveDoc` 记入 `removed_ids`（`:955-964`）、`_apply_manager_output` 按 `_stable_id` 分流 `store_dict`/`ephemeral_dict`（`:941-975`）、`final_puts` **仅当 `kind`/`content` 变化才生成**（`:1109`、`:1251`）[源码证据] |
| **反思机制** | 三层：① `reflection.py:110` `ReflectionExecutor`（后台调度器，非反思逻辑本身，`reflector` 是外部传入的 `Runnable`）；② `extraction.py:217` `MemoryManager` 的 `max_steps` 多轮 "Extract → Compare → Synthesize → Done" 自我精炼循环；③ `prompts/optimization.py:27` `create_prompt_optimizer`（`gradient` / `metaprompt` / `prompt_memory`，`:106` "uses reflection to propose improvements"）[源码证据] |
| **记忆管理工具** | `create_manage_memory_tool`（create/update/delete，`tools.py:25-356`）、`create_search_memory_tool`（query/limit/offset/filter，`tools.py:362-486`）、`create_memory_manager`（`:536`）、`create_memory_store_manager`（`:1666`）、`create_memory_searcher`（`:695`）、`create_thread_extractor`（`:113`）、`MemoryStoreManager` 的 `get/search/put/delete/aget/asearch/aput/adelete/get_namespace`（`:1318-1663`）[源码证据] |
| **Store / namespace / LangGraph 集成点** | `namespace` 默认 `("memories", "{langgraph_user_id}")`（`extraction.py:848`、`:1678`，`utils.NamespaceTemplate` 运行时用 `config["configurable"]` 填充）；`store` 为 `langgraph.store.base.BaseStore`，未显式传入时 `get_store()` 从 LangGraph context 取（`extraction.py:897-913`、`tools.py:489-497`）；`LocalReflectionExecutor._process_queue` 注入 `Runtime(store=self._store)` 与 `var_child_runnable_config`（`reflection.py:428-436`）；`RemoteReflectionExecutor` 用 `client.runs.create` 与 `store.search_items`（`:182-195`、`:214-215`）[源码证据] |
| **后台记忆处理触发方式** | 无定时器/调度器，采用**显式 `submit()` + 延迟执行**：`ReflectionExecutor(...).submit(payload, after_seconds=N)`；本地 `PriorityQueue` 按 `(time.time()+after_seconds, task)` 排序，worker 线程到点执行 `reflector.invoke`（`reflection.py:273-329`、`:401-471`）；远程用 `runs.create(..., after_seconds=..., multitask_strategy="rollback", if_not_exists="create")`（`:182-195`）[源码证据]。同一 `thread_id` 的新 submit 会取消旧 pending 任务（`:308-312`），实现"合并最近的反思请求" [源码证据]。README `:15` 称 "Background memory manager that automatically extracts, consolidates, and updates agent knowledge"，但**自动触发需调用方在业务流程里自行调用 `submit()` 或 `manager.ainvoke()`**（示例见 `extraction.py:1782-1784` 在 agent 响应后 `await manager.ainvoke(...)`）[源码证据] [项目文档] |

---

# 三、JMR 复用与差距总表（JarvisAI 约束下）

> 约束：不替换 JME；不引入第二套完整记忆系统；反思结果不得直接覆盖原始记忆；不得绕过统一记忆管理层 [项目文档]。
> JME 现状以 repo-auditor 的 `deliverables/reports/_research/JME-Current-State.md` 为准；本节路径经本 Agent 只读核对存在（JME 实际根目录为 `d:/JarvisAI/jme/`）[实测结果]。

## 3.1 JMR 可直接复用 JME 现有能力清单（带文件路径）[源码证据] [项目文档]

| JME 能力 | 文件路径（经核对） | 直接承接的 JMR 流程 |
|---|---|---|
| 反思引擎三件套 `summarize / detect_conflicts / suggest_merge`，LLM 与 local 双路 | `jme/app/services/reflection/engine.py:52`（`class ReflectionEngine`）、`:103`、`:155`、`:195`；`jme/app/services/reflection/local.py:84` [源码证据] | JMR 的反思/冲突/合并建议生成，**不必重写**；LLM 失败回退确定性本地 [项目文档] `JME-Current-State.md:338` |
| 统一写入网关 / 建议与执行分离 | `jme/app/services/approval_service.py:94-116`（`review`）、`:247-389`（`_commit_atomic`）[项目文档] `JME-Current-State.md:334`；本 Agent 核对 `:1`（"atomic candidate approval and UNKNOWN transaction recovery"）、`:50`（`UNKNOWN = "UNKNOWN"`）[源码证据] | JMR 的 `APPLIED` 只能由此网关落，反思产物只能作为 PENDING 建议进入 |
| UNKNOWN 崩溃恢复 | `jme/app/services/approval_service.py:118-154`（`recover_unknown()`）；`jme/app/api/routes/extraction.py:211`；`jme/app/database/migrations.py:395-413`（`transaction_result TEXT NOT NULL DEFAULT 'UNKNOWN'`）[源码证据] | 后台反思任务失败/中断后的状态收敛范式 |
| 四张建议表（不新建第二套） | `jme/app/database/migrations.py:88`（`memory_audit_logs`）、`:230`（`memory_summaries`）、`:256`（`memory_corrections`）、`:279`（`memory_merges`）；另有 `:398` `approval_events`、`:362` `block_events`、`:378` `extraction_events` [源码证据] | JMR proposal 直接落 `memory_summaries`/`memory_corrections`/`memory_merges` 的 PENDING 状态 [项目文档] `JME-Current-State.md:339` |
| 审计日志基座 | `jme/app/database/migrations.py:88-95`；`jme/app/repositories/memory_repository.py:148-178`（AuditBus 基座）[项目文档] `JME-Current-State.md:340` | 反思任务审计的落库底座（字段需扩展，见 §3.4） |
| 成本保护 | `jme/app/services/llm/budget.py:18-20`（`PERIOD_DAYS=30`）、`:23-111`（`BudgetGuard`）；`jme/app/config.py:85`（`llm_budget_cny: float = 0.0`）、`:92`（`auto_save_enabled: bool = False`）、`:191`（`JME_LLM_BUDGET_CNY`）、`:197`（`JME_AUTO_SAVE_ENABLED`）[源码证据]；`jme/app/container.py:92`（`limit_cny=self.settings.llm_budget_cny` 接线）、`jme/app/services/extraction/engine.py:91` [源码证据] | 金额预算与「默认 OFF」约定直接承接；JMR 后台反思默认关闭 [架构建议] |
| 内容指纹 / TOCTOU 防护 | `jme/app/core/fingerprint.py:40-76`；`jme/app/database/models.py:137-144`（`content_fingerprint` + `decision_version`）[项目文档] `JME-Current-State.md:336`；`jme/app/services/approval_service.py:196-205`、`:279-287` [项目文档] | 冲突保护：批准前后各校验一次，内容变更使批准依据失效 |
| ORM 写入安全门 | `jme/app/database/models.py:20-49`、`:249-250`（flush 前 `assert_writable`）[项目文档] `JME-Current-State.md:337` | 保证 JMR 无法绕过统一记忆管理层 |
| 安全门 / 脱敏 | `jme/app/core/security_gate.py:198-287`、`jme/app/core/sensitive.py:112-177` [项目文档] `JME-Current-State.md:345` | 反思输入/输出脱敏、PII 分流 |
| 混合检索（SQLite 权威 + FTS5 + Qdrant 嵌入式 + RRF） | `jme/app/services/hybrid_search_service.py:247-400`、`jme/app/api/routes/hybrid.py` [项目文档] `JME-Current-State.md:342`、`:95`（Qdrant 嵌入式本地文件） | 反思任务的「输入范围」检索，无需新检索栈 |

## 3.2 从 Letta / LangMem 可借鉴的算法与数据结构（带源码出处）[源码证据] [架构建议]

| 借鉴项 | 源码出处 | 落地到 JMR 的用法 |
|---|---|---|
| **三步反思提示框架**（Extract & Contextualize / Compare & Update / Synthesize & Reason，含置信度 `p(x)`、去冗余、保留惊喜与高频信息） | `https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/extraction.py:185-206` `_MEMORY_INSTRUCTIONS` | 重写/增强 `ReflectionEngine` 的 system prompt；输出带置信度与依据，便于审批 [架构建议] |
| **三态更新开关** `enable_inserts / enable_updates / enable_deletes`（删除默认 False） | `extraction.py:224-226`、`:542-544`、`:1674-1675` | JMR 建议类型的白名单；默认禁止"删除原始记忆"，只产出 summary/merge/correction 建议 [架构建议] |
| **稳定幂等 ID** `uuid5(NAMESPACE_DNS, (namespace,key))` | `extraction.py:937-938` `_stable_id` | 反思任务/建议的去重键，避免同一记忆被重复建议 [架构建议] |
| **仅变化才写 + existing 原样保留** | `extraction.py:291-293`、`:397-399`、`:1109`、`:1251`、`:1132-1135`；Letta `letta/services/agent_manager.py:1768-1779` `update_memory_if_changed_async` | 减少无效写入、降低冲突；与「不覆盖原始记忆」一致 [架构建议] |
| **多阶段反思 `phases`** | `extraction.py:818-822` `MemoryPhase`、`:977-989` `_build_phase_manager`、`:1087-1100` | JMR 十二步流程拆成可配置 phase（每阶段独立 `enable_inserts/deletes`、`include_messages`）[架构建议] |
| **召回上限与排序截断** `query_limit=5` + 按 `score` 降序 | `extraction.py:847`、`:991-1004` `_sort_results` | 反思任务的「输入范围」上限，直接对应成本保护里的批次上限 [架构建议] |
| **后台调度：延迟 + 同 thread 去重取消 + 增量范围** | LangMem `reflection.py:273-329`（`after_seconds`、`thread_id` 去重）、`:401-471` `_process_queue`；Letta `letta/groups/sleeptime_multi_agent_v4.py:140-154`（`sleeptime_agent_frequency`、`last_processed_message_id`）、`:171-199`（`Run` + `safe_create_task`） | JMR 任务编排器：频率门控（每 N 轮/间隔）、按 `last_processed_id` 增量取消息、同范围任务合并取消、Run 状态机 [架构建议] |
| **Run 状态机 + 失败原因记录** `created → running → completed/failed`，`metadata={"result"/"error"}`、`completed_at`、`stop_reason` | Letta `letta/groups/sleeptime_multi_agent_v4.py:178-186`、`:213-214`、`:270-289` | 直接作为 JMR `reflection_runs` 审计表的字段设计参照（任务 ID / 结果 / 时间 / 失败原因）[架构建议] |
| **块级写权限 `read_only` + 乐观锁 `version` + 历史快照表** | Letta `letta/orm/block.py:49`、`:56-61`；`letta/orm/block_history.py:15-48`；`letta/services/tool_executor/core_tool_executor.py:320`、`:354`、`:744` | 冲突保护：受保护记忆不可被反思改写；并发写入用版本号 + 历史链可回滚 [架构建议] |
| **编辑工具的确定性校验**（`old_string` 唯一性、`insert_line` 范围、禁止展示用行号前缀） | Letta `core_tool_executor.py:357-391`、`:694-720`；`constants.py:161-164` `MEMORY_TOOLS_LINE_NUMBER_PREFIX_REGEX` | JMR 生成 correction/merge 建议时，用确定性校验替代 LLM 自由覆盖，防止误改 [架构建议] |
| **短期摘要的 token 阈值触发 + 已摘要 ID 集合** | LangMem `short_term/summarization.py:106-117`、`:53-63`；Letta `constants.py:83` `SUMMARIZATION_TRIGGER_MULTIPLIER=0.9` | 成本保护：`token 上限` 与「输入范围」的触发条件 [架构建议] |
| **工具级 action 白名单 + id 约束** | LangMem `tools.py:34-36`、`:278-291` | JMR 建议动作类型的枚举与校验 [架构建议] |
| **LLM 调用次数可预算化** | LangMem `prompts/optimization.py:242-245`（metaprompt 1-5 / gradient 2-10 calls）、`extraction.py:244-245` `max_steps=1`；Letta `constants.py:75` `DEFAULT_MAX_STEPS=50` | 成本保护里的「单次任务 LLM 调用次数上限」参数化 [架构建议] |

## 3.3 必须自主实现的部分 [架构建议] [未验证]

1. **JMR 反思任务编排器**：触发策略（定时 / 事件 / 每 N 轮）、批次切分、输入范围界定（结合 `hybrid_search_service` 与 `last_processed_id` 式增量游标）、任务去重与取消、失败重试 [架构建议]。Letta/LangMem 均只给"调度骨架"，不提供与 JME 表/审批网关的适配 [源码证据]。
2. **`reflection_runs`（或等价）审计表与字段扩展**：任务 ID、模型、输入范围、输出、建议、结果、时间、token、失败原因 —— JME 现有 `memory_audit_logs` / `approval_events` 未覆盖「模型 / token / 输入范围 / 失败原因」这四个维度 [架构建议]；字段设计可照 Letta `Run` 与 `BillingContext` [源码证据]，但**具体 JME 表字段以 repo-auditor 结论为准** [未验证]。
3. **CostGovernor 四维扩展**：现有 `BudgetGuard` 是「滚动 30 天金额窗口」（`jme/app/services/llm/budget.py:18-20`）[项目文档]，JMR 还需要 **频率上限 / 批次上限 / 单次任务 token 上限 / 指定模型**；上述阈值在两个参考项目里均无现成可搬的通用实现 [架构建议] [未验证]。
4. **「建议 → JME 网关」适配层**：把 JMR 反思产物转换为 `memory_summaries` / `memory_corrections` / `memory_merges` 的 PENDING 行，并唯一经 `ApprovalService.review()` 落 `APPLIED`；禁止任何直写 `memory_records` 的路径 [架构建议] [源码证据]。
5. **并发反思下的冲突保护扩展**：乐观锁版本号 / 任务级去重键 / TOCTOU 二次校验在「多个后台任务同时产建议」场景的落地 [架构建议]。JME 已有 `content_fingerprint` + `decision_version` 单候选防护 [项目文档]，但跨批次并发语义需补 [未验证]。
6. **UNKNOWN 恢复在反思任务上的适配**：`recover_unknown()` 目前面向候选批准事务，需扩展到反思任务的状态收敛（重读真实库状态，不凭异常断言回滚）[架构建议] [源码证据]。

## 3.4 JMR 四项硬需求在现有 JME 里的「已有 / 缺」对照 [项目文档] [架构建议] [未验证]

| 硬需求 | JME 已有（可直接承接） | JME 缺 / 需 JMR 补 | 参考出处 |
|---|---|---|---|
| **建议与执行分离** | ✅ 候选 → `ApprovalService.review()` 单事务 → `memory_records`；四张建议表 PENDING；ORM `assert_writable` 阻断直写 [项目文档] `JME-Current-State.md:149-167`、`:334`、`:337` | JMR 反思产物到建议表的**适配层**（不得新开写入通道）[架构建议] | Letta 反而**缺**此机制（sleeptime agent 直接改 blocks）[源码证据] `sleeptime_multi_agent_v4.py:263`、`:769`；LangMem 也**缺**（`store.aput` 直写）[源码证据] `extraction.py:1132-1135` |
| **冲突保护** | ✅ `content_fingerprint` + `decision_version` 双次 HMAC（TOCTOU）、`detect_conflicts`、ORM 写入安全门、`UNKNOWN` 恢复 [项目文档] `JME-Current-State.md:165-166`、`:336`、`:335`；[源码证据] `jme/app/services/reflection/engine.py:155` | 跨批次并发反思任务的版本冲突、任务级去重 [架构建议] [未验证] | Letta `version` 乐观锁 + `block_history`（`orm/block.py:56-61`）、`update_memory_if_changed_async`（`agent_manager.py:1768-1779`）；LangMem `_stable_id` + `thread_id` 去重（`extraction.py:937`、`reflection.py:308-312`）[源码证据] |
| **审计**（任务 ID / 模型 / 输入范围 / 输出 / 建议 / 结果 / 时间 / token / 失败原因） | ⚠️ 部分：`memory_audit_logs`（`migrations.py:88`）、`approval_events`（`:398`）、`block_events`（`:362`）、`extraction_events`（`:378`）、AuditBus 基座 [项目文档] `JME-Current-State.md:340`；含时间、结果、事件类型 [源码证据] | ❌ **模型 / 输入范围 / 输出原文 / token / 失败原因** 五类字段未见覆盖；缺「反思任务」这一审计主体与任务 ID [架构建议] [未验证] | Letta `Run`（`run_id`、`status`、`metadata.result/error`、`completed_at`、`stop_reason`、`BillingContext`）是完整参照（`sleeptime_multi_agent_v4.py:178-186`、`:270-289`）[源码证据] |
| **成本保护**（频率 / 批次 / token 上限 / 模型 / 预算） | ✅ 金额预算 `BudgetGuard` 滚动 30 天 + `llm_budget_cny` + `auto_save_enabled=False` 默认关闭 + 脱敏 [源码证据] `jme/app/config.py:85`、`:92`；`jme/app/container.py:92`；[项目文档] `JME-Current-State.md:343-345` | ❌ **频率上限 / 批次上限 / 单次任务 token 上限 / 指定模型** 四维缺；`BudgetGuard` 只管金额窗口 [架构建议] [未验证] | Letta `sleeptime_agent_frequency`（每 N 轮）、`SUMMARIZATION_TRIGGER_MULTIPLIER=0.9`、`DEFAULT_MAX_STEPS=50`、`last_processed_message_id` 增量（`sleeptime_multi_agent_v4.py:140-154`、`constants.py:75`、`:83`）[源码证据]；LangMem `after_seconds`、`query_limit=5`、`max_steps`、`enable_inserts/deletes` 开关、`metaprompt 1-5 / gradient 2-10 LLM calls`（`reflection.py:167`、`extraction.py:847`、`:244-245`、`prompts/optimization.py:242-245`）[源码证据] |

## 3.5 明确不建议复用的设计及原因 [架构建议] [风险]

| 不复用项 | 原因 |
|---|---|
| Letta V1 整体服务端（Postgres+pgvector / FastAPI / `compose.yaml` / 多 agent group / `temporalio` / `apscheduler` / OTEL / ClickHouse） | 等价于引入第二套完整记忆系统与基础设施，违反「不替换 JME、不引入第二套」；且 V1 已退役、`main` 分支无源码 [项目文档] [风险]；[源码证据] `compose.yaml:2-58`、`pyproject.toml:11-82` |
| Letta `memory_rethink` / sleeptime agent **直接改写 memory blocks** | 反思结果直接覆盖原始记忆、绕过审批，违反「不允许反思结果直接覆盖原始记忆」「不绕过统一记忆管理层」[架构建议]；[源码证据] `core_tool_executor.py:743-773`、`sleeptime_multi_agent_v4.py:263` |
| Letta `letta-code`（TypeScript 当前活跃实现）/ Letta Cloud / `billing_context` 云端计费链路 | 不在本次研究对象、未取证 [未验证]；企业服务耦合，JMR 不需要 [项目文档] `README.md:5`、`:25` |
| LangMem 的 `BaseStore` / `namespace=("memories","{langgraph_user_id}")` / LangGraph Runtime 注入 / `RemoteReflectionExecutor` | 要求 LangGraph Platform 与 `langgraph_sdk`，与 JME 的 SQLite+FTS5+Qdrant 嵌入式栈不兼容；会形成第二套存储与写入通道 [风险]；[源码证据] `reflection.py:14-20`、`:157-158`、`:182-195`、`extraction.py:848`、`:897-913` |
| LangMem `create_manage_memory_tool` 让 Agent 在 hot path 直接 create/update/delete | 无「建议→审批→执行」，与 JMR 硬需求冲突 [风险]；[源码证据] `tools.py:271-337` |
| LangMem `trustcall.create_extractor` 作为硬依赖 | 可借鉴其 JSON patch / 三态判定**思想**，但不必引入该依赖；JME 已有 `ReflectionEngine` 的 LLM+local 双路可直接承载 [架构建议]；[源码证据] `extraction.py:25`、`:253` |
| LangMem `create_memory_store_manager` docstring 声称的 "versioned history"（`:1684`） | 代码中未见版本历史实现，属文档夸大，不可作为已具备能力照抄 [风险]；[源码证据] `extraction.py:1132-1135`、`:1684` |
| Letta `memory_finish_edits` 空实现 / `DEPRECATED_LETTA_TOOLS` | 是占位或已弃用，无借鉴价值 [源码证据] `core_tool_executor.py:775`、`constants.py:116` |

## 3.6 首选参考项目与理由 [架构建议]

**首选 LangMem，Letta 作为「后台编排与权限/版本」的补充参照** [架构建议]。

理由：① LangMem 是 MIT 许可的轻量 Python 库（0.0.30、91 文件、24 个 .py），核心价值恰是 JMR 需要的**提取/整合/更新判定算法与数据结构**（`_MEMORY_INSTRUCTIONS`、三态开关、`_stable_id`、`phases`、`query_limit`、Reflect/Compare/Synthesize 循环、后台延迟队列），移植成本低且不引入第二套存储 [源码证据] [实测结果]；② Letta 的强项在**工程编排**（频率门控、增量范围、Run 状态机与失败原因、`read_only`、`version` 乐观锁、`block_history` 版本链、`update_memory_if_changed_async`），正好补 JMR 缺的「审计字段设计 / 冲突保护 / 成本频率控制」，但其整体是已退役的重型 V1 服务端，只取概念不取运行时 [源码证据] [项目文档]；③ 两者的许可证（Apache-2.0 / MIT）均允许商用与修改后再分发，但须保留 LICENSE/NOTICE 与版权声明 [源码证据]；④ 两者**都缺** JMR 最关键的四项硬需求中的「建议与执行分离」与「任务级审计/成本保护」，这部分必须以 JME 现有 `ApprovalService` + 四张建议表 + `BudgetGuard` 为基座自主扩展，不能靠引入外部项目解决 [架构建议] [项目文档]。

---

## 附录：本次未验证项 [未验证]

- `letta-ai/letta-code`（TypeScript 当前实现）：元信息 / LICENSE / tree 路径级证据已实测（§0.7）；其 reflection / sleep-time 实现正文、依赖清单、NOTICE / TERMS / 商标条款、continual learning 具体形态 [未验证]
- 两项目的运行时行为：未启动服务、未连数据库、未跑 pytest、未实测 LLM 调用与 token 消耗 [未验证]
- Letta V1 生产库实际 schema、`alembic` 迁移是否全部成功执行 [未验证]
- LangMem 与 `trustcall>=0.0.39` 的实际 JSON patch 语义（仅读调用侧，未读 trustcall 源码）[未验证]
- JME 生产库现状、v6 迁移动态、003-C 签名授权落地情况（以 `JME-Current-State.md` §5.2 / §10 为准）[未验证]
- 商业化合规的完整法律结论（以 license-auditor 文档为准）[项目文档]
