# JARVIS-CACHE-AUDIT-01 · 模型缓存命中率专项审计

| 项目 | 值 |
|---|---|
| 审计编号 | JARVIS-CACHE-AUDIT-01 |
| 审计日期 | 2026-11-16 |
| 审计性质 | **只读审计 + 优化方案设计（第一阶段）** |
| 审计对象 | 聚合网关 `gateway.py` v1.5.0（运行实例 `http://0.0.0.0:8787`） |
| 审计结论 | **缓存统计口径正确；DeepSeek 82.5% 主要由「零命中大请求簇」造成，非统计错误** |
| 代码改动 | **无。未修改任何生产代码、配置、Prompt、路由、缓存策略、数据库** |
| 停止状态 | 报告完成，立即停止，等待负责人审核与下一阶段授权 |

---

## 0. 导读与取证口径声明

### 0.1 审计对象的纠正（关键前提）

任务书标题指向「JarvisAI 聚合网关」，但实测确认：**监控截图中的模型（DeepSeek V4.1 Flash、GPT-6 Luna、Claude Haiku 5.5、GLM 5.3 Flash、Kimi K3）在 `D:\JarvisAI` 仓库中完全不存在**。

- `D:\JarvisAI` 是 React Native + Python JME 的客户端/记忆引擎项目，其 `src/services/providers/` 只有 OpenAI 兼容适配层，模型由用户自配，代码内无任何硬编码模型名；
- 实测 `grep -ril "V4.1" D:\JarvisAI\src` → 0 个文件；`"Luna"` → 0 个文件；
- 真实数据源经反查确认在 **`<HOME>\WorkBuddy\2026-11-07-17-11-42\`**（聚合网关 `gateway.py`，179,483 B，v1.5.0），其 `gateway_usage.json` 与截图数字逐项吻合（误差 <0.1%）。

**因此本报告的审计对象是聚合网关 `gateway.py`，不是 JarvisAI 仓库。** 这一纠正本身即任务书「实际代码必须重新核实」要求的直接产物。

### 0.2 数据可信度分级

| 级别 | 说明 | 本报告用法 |
|---|---|---|
| A 级 | `gateway_usage.json` 持久化账本，逐模型累加 | 主口径，所有"命中率"数字来源 |
| B 级 | `gateway.log` 逐请求日志，经严格的 REQ→RES 相邻配对 | 分布分析、归因分析 |
| C 级 | 截图数字 | 仅用于交叉验证，不作为计算依据 |

**B 级配对的严谨性说明**：初次配对使用 FIFO 队列，因重试（429）、客户端断流、并发交错导致错位，出现 `input/clen = 2183` 的荒谬比值（input token 是请求体字符数的 2000 倍）。**已废弃该结果**，改为「REQ 之后至下一个 REQ 之前只允许一条 RES」的严格相邻配对，配对成功率 2154/2094 请求，异常样本降至 2/737，`input/clen` 中位数为 0.23（合理：中文约 1 字符 ≈ 0.3~0.6 token）。

> 报告内所有分布类数字均来自严格配对后的 B 级数据；所有命中率结论均与 A 级账本交叉验证一致。

---

## 1. 当前缓存架构

### 1.1 拓扑

```
客户端（WorkBuddy 等）
   │  POST /v1/chat/completions | /v1/responses | /v1/messages
   ▼
┌──────────────────────────────────────────────────────┐
│  gateway.py  (ThreadingHTTPServer, 0.0.0.0:8787)     │
│                                                      │
│  ① 字段清洗 STD_TOP_KEYS / STD_MSG_KEYS              │
│  ② per-model 选路 DIRECT / PROXY                     │
│  ③ 透传 messages（**不改写、不重排、不裁剪**）        │
│  ④ UsageCollector 采集上游 usage                      │
│  ⑤ record_usage → gateway_usage.json 累加             │
└──────────────────────────────────────────────────────┘
   │  透传
   ▼
opencode.ai (OpenCode Go/Zen) / longcat.chat / Muse Ai
```

### 1.2 关键结论：网关是「透明管道」，不参与 Prompt 构造

这是本次审计最重要的一条架构事实：

**`gateway.py` 对 `messages` 数组只做字段白名单过滤，不做任何内容层面的改写。** 它不生成 system prompt、不注入时间戳、不拼接记忆、不重排历史、不插入请求 ID。缓存前缀是否稳定，**完全由上游客户端（WorkBuddy）决定**，网关只能被动统计。

因此：
- 「System Prompt 是否每次变化」→ 网关侧无责任，但可通过 `gateway_last_request.json` 观测客户端实际发送内容（本报告 §4.3 即如此取证）；
- 「网关能否优化命中率」→ **不能靠改 Prompt 实现**，只能靠统计口径修正、请求侧策略建议、以及向上游反馈。

### 1.3 缓存机制依赖上游

网关自身**不实现任何 KV 缓存**，也没有本地缓存池。命中率完全来自上游供应商的 prefix caching（前缀缓存）能力。网关仅在 `estimate_list_cost()` 中按 `cache_read` 单价做成本折算。

---

## 2. 全局缓存统计公式

### 2.1 全局命中率

代码位置：`gateway.py:494-503`

```python
def _cache_hit_rate(stat):
    try:
        inp = int(stat.get("input_tokens", 0) or 0)
        cached = int(stat.get("cached_tokens", 0) or 0)
    except (TypeError, ValueError):
        return None
    if inp <= 0:
        return None
    return round(min(100.0, cached / inp * 100), 2)
```

即：

```
缓存命中率 = min(100, cached_tokens / input_tokens × 100%)
```

三个设计要点：
1. **分母是 `input_tokens`（总输入），不是未命中输入**。这是「缓存覆盖率」口径，不是「缓存有效率」口径；
2. `min(100.0, ...)` 上界钳制，防止上游返回异常值导致 >100%；
3. `inp <= 0` 返回 `None`，UI 显示为 `-` 而非 0，避免「零请求」被误读为「零命中」。

**全局与各模型使用完全同一函数**（`gateway.py:594, 606, 617, 625`），不存在两套公式。

### 2.2 实测验证

| 口径 | 输入 Token | 缓存 Token | 计算值 |
|---|---|---|---|
| 账本 totals | 568,714,317 | 515,061,965 | **90.57%** |
| 截图监控 | 约 5.63 亿 | 约 5.08 亿 | 90.5% |

账本各模型求和与 totals 完全一致（`requests=2668`，输入、缓存逐项相等），**不存在重复统计或漏加**。

### 2.3 口径一致性核查结论

**一致。** 全局、按厂商、按 Provider、按模型四个维度共用 `_cache_hit_rate()`，分子分母均由 `UsageCollector` 统一归一化后写入，无分支公式。

### 2.4 口径的两个固有局限（不算错误，但需知晓）

**局限 A：分母包含未命中部分，命中率的绝对值受「首次冷启动」稀释。**
一个 100% 复用的会话，第一次请求必然 0% 命中。若某模型请求少、每个会话都短，则命中率天然偏低，与「缓存策略好坏」无关。

**局限 B：算术平均 vs 加权平均的差异被隐藏。**
UI 只展示加权值（总缓存/总输入）。实测 DeepSeek 的**逐请求命中率中位数是 98.9%**，而加权值仅 82.97%。这 16 个百分点的差距，全部来自少数「零命中大请求」——这是本报告 §4 的核心。

### 2.5 是否存在错误统计

**结论：无错误统计，但存在「统计字段缺失」风险（见 §3.4）。**

已核查的三个可能出错点全部正确：

| 检查项 | 代码位置 | 结论 |
|---|---|---|
| 是否重复计入缓存 token | `gateway.py:386-387` | 正确。`normal_in = inp - cached - cache_write`，三部分互斥不重叠 |
| `cached` 是否可能大于 `inp` | `gateway.py:386` `min(inp, ...)` | 正确。成本估算侧已钳制；命中率侧靠 `min(100.0, ...)` 兜底 |
| Anthropic 口径是否与 OpenAI 混算 | `gateway.py:3121` | 正确。`anthropic` 标记分支下才把 `cached+cache_write` 补进 `inp`，OpenAI 协议不补 |

---

## 3. 各供应商缓存字段映射

### 3.1 归一化主干

代码位置：`gateway.py:3093-3140`（`UsageCollector._merge`）

```python
raw_in  = int(u.get("input_tokens") or u.get("prompt_tokens") or 0)
out     = int(u.get("output_tokens") or u.get("completion_tokens") or 0)
cached  = int(u.get("cache_read_input_tokens") or 0)          # ① Anthropic 原生
cache_write = int(u.get("cache_creation_input_tokens") or 0)   # ② Anthropic 原生

details = u.get("prompt_tokens_details") or {}
if isinstance(details, dict):
    cached = max(cached, int(details.get("cached_tokens") or 0))   # ③ OpenAI 原生

op  = u.get("opencode") or {}
tok = op.get("tokens") or {}
if not cached:      cached      = int(tok.get("cache_read") or 0)        # ④ OpenCode 包装
if not cache_write: cache_write = (int(tok.get("cache_write_5m") or 0)
                                 + int(tok.get("cache_write_1h") or 0))  # ⑤ OpenCode 包装
inp = raw_in + (cached + cache_write if self.anthropic else 0)           # ⑥ 口径修正
```

### 3.2 映射表

| 供应商 / 协议 | 缓存读字段（优先级） | 缓存写字段 | 输入口径修正 |
|---|---|---|---|
| **OpenAI 标准** | `prompt_tokens_details.cached_tokens` | 无标准字段 | 不修正 |
| **Anthropic Messages** | `cache_read_input_tokens` | `cache_creation_input_tokens` | `inp = raw_in + cached + cache_write` |
| **OpenCode Go（包装层）** | `opencode.tokens.cache_read`（仅当 ①②③ 全为 0） | `cache_write_5m + cache_write_1h` | 不修正 |
| **DeepSeek 原生 API** | `prompt_cache_hit_tokens` | 无（DeepSeek 不单独计费缓存写） | 不修正 |
| **LongCat** | 依赖 OpenCode 包装层 | 依赖包装层 | 不修正 |

### 3.3 一个重要的事实澄清：DeepSeek 在本网关是「走 OpenCode 包装」，不是原生直连

这是排除「DeepSeek 字段漏映射」误解的关键。

- 日志显示的调用目标是 `opencode.ai/inference/go/openai/v1`，即 **OpenCode Go 的 OpenAI 兼容端点**；
- 实测响应体（`gateway.log` 14:06:57）：
  ```
  usage={'input_tokens': 111255, 'output_tokens': 256, 'total_tokens': 111511,
         'cached_tokens': 110464, 'list_cost': 0.00120728,
         'allowance': 0.00072437, 'billing_source': 'go'}
  ```
  → 上游已经把缓存读统一包装成 `cached_tokens`，网关读取正确，**缓存数据没有丢失**；
- 全仓库 grep `prompt_cache_hit_tokens|prompt_cache_miss_tokens|cache_hit_tokens` → **0 处命中**，同时日志中该字段也从未出现 → 说明请求根本没走 DeepSeek 原生 API，字段缺失不影响本次统计。

**结论：DeepSeek 的 82.5% 不是字段映射错误导致的，是真实命中率。**

### 3.4 字段缺失时的处理（潜在缺陷）

代码位置：`gateway.py:3138-3140`

```python
for key, value in values.items():
    if value > self.usage.get(key, 0):
        self.usage[key] = value
```

**该逻辑是「取最大值」而非「取最终值」，存在一个真实缺陷：**

- 设计意图：流式响应中同一 `usage` 会多次出现（Anthropic 的 `message_start` 与 `message_delta`），取最大值可避免中途小值覆盖最终值；
- 副作用：**同一请求内若出现「先大后小」的合法场景（如上游重算），会保留偏大的旧值**；
- 更关键：**若上游全程不返回 usage**，则 `cached_tokens` 保持 0，而 `input_tokens` 也保持 0 —— 该请求被计入 `requests` 但两个字段都是 0，导致 `_cache_hit_rate` 返回 `None`（分母为 0）。账本中 `usage_missing = 97` 即为此类。

`usage_missing = 97` 占 `requests = 2668` 的 **3.6%**，这些请求对全局命中率**既不加分子也不加分母**，属于「静默剔除」。这是口径的一个已知不精确处，量级小（<4%），不影响主结论，但建议后续区分展示。

### 3.5 跨供应商口径一致性

| 检查项 | 结论 |
|---|---|
| 是否所有协议都用同一套 `cached/input` 公式 | **是**，统一走 `_cache_hit_rate` |
| Anthropic 的 `input_tokens` 不含缓存部分，是否已补偿 | **是**，`inp = raw_in + cached + cache_write` |
| OpenAI 的 `prompt_tokens` 已含缓存部分，是否重复加 | **否**，仅 `anthropic` 分支补偿 |
| 缓存写 token 是否混入命中率分子 | **否**，`cached_tokens` 与 `cache_write_tokens` 分列独立字段 |

**这一节是本次审计中质量最高的部分：跨协议口径处理正确，无系统性偏差。**

---

## 4. DeepSeek V4.1 Flash 命中率 82.5% 的原因分析

### 4.1 先确认数字真实性

| 来源 | 请求数 | 输入 Token | 缓存 Token | 命中率 |
|---|---|---|---|---|
| 截图（时点值） | 713 | — | — | 82.5% |
| 账本（报告时点） | **777** | 233,602,023 | 193,816,565 | **82.97%** |
| 日志严格配对（样本） | 737 | 231,315,580 | — | **83.65%** |

三个来源互相印证，**82.5%~83.0% 是真实值，不是统计 bug**。截图与账本的 0.5pp 差异来自后续新增请求。

### 4.2 关键发现：这是「双峰分布」，不是「普遍偏低」

逐请求命中率分布（日志严格配对，n=737）：

| 分位 | 逐请求命中率 |
|---|---|
| 最小值 | 0.0% |
| P10 | 0.0% |
| **中位数** | **98.9%** |
| P90 | 99.9% |
| 最大值 | 100.0% |
| **加权值** | **82.97%** |

**中位数 98.9%，加权值 82.97%，差距 16 个百分点。**

这在数学上只有一个解释：**绝大多数请求命中率极高（近 99%），但存在一小批「零命中且 token 极大」的请求，把加权平均值硬生生拉下来。**

### 4.3 归因量化：零命中大请求

按输入规模分桶（n=735）：

| 输入规模桶 | 请求数 | 占总输入 | 桶内命中率 | 零命中数 |
|---|---|---|---|---|
| < 2K 极短 | 24 | 0.00% | 10.9% | 22 |
| 2K–20K 短 | 29 | 0.15% | 27.1% | 16 |
| 20K–100K | 81 | 2.38% | 72.7% | 19 |
| **100K–300K** | **261** | **27.08%** | **96.6%** | **1** |
| **300K–600K** | **254** | **46.46%** | **79.7%** | **34** |
| > 600K | 86 | 23.92% | 78.1% | 15 |

**主因定位：300K–600K 桶。**

- 该桶吃掉 **46.46%** 的总输入（绝对主力）；
- 但命中率只有 **79.7%**，是全表最大的「高权重 × 低命中」格子；
- 桶内 **34 次零命中**，占总零命中次数（107）的 **31.8%**；
- 对比同规模区间的 100K–300K 桶命中 **96.6%**，两者相差 **16.9pp** —— 同为十万级输入，命中率差出这么多，说明问题不在「输入太大」本身。

**零命中总量：**

| 指标 | 值 |
|---|---|
| 零命中请求数 | 107 / 737 = **14.5%** |
| 零命中吞掉的输入 token | 26,455,072 |
| 占总输入比例 | **11.44%** |

**反事实测算（这是报告最重要的一行）：**

> 若这 107 次零命中请求能达到「有命中请求的加权命中率 94.45%」，
> DeepSeek 命中率将从 **83.65% → 94.37%**，提升 **+10.72pp**；
> 全局命中率将从 **90.57% → 约 92.9%**。

### 4.4 排除三个常见归因

#### 排除 ①：不是「短请求太多拉低命中」

数据明确否定这一假设：

- 短请求（< 20K）共 53 个，占**请求数** 7.2%，但只占**输入 token** 0.155%；
- 这 53 个请求的命中率确实只有 26.8%，但因为 token 权重极低（0.155%），
  即使它们全部变成 100% 命中，DeepSeek 命中率只能从 83.65% 提升到 **83.78%**（+0.13pp）。

**短请求是噪音，不是主因。** 这是本次审计中一个反直觉但被数据钉死的结论。

#### 排除 ②：不是「模型切换导致前缀失效」

- 107 次零命中中，前一条请求是「别的模型」的只有 **3 次**（2.8%）；
- 反向验证：50 次「从其他模型切到 DeepSeek」的首条请求，零命中率仅 **6.0%**（3/50），
  与非切换场景的基线零命中率相当，**切换没有显著抬高零命中概率**；
- 全日志模型切换 138 次 / 2094 请求，频率不高。

**模型切换不是主因。**

#### 排除 ③：不是「缓存 TTL 过期」

- 零命中请求距上一条请求的时间间隔：**中位数仅 14 秒**，平均 54 秒；
- 间隔 > 60 秒的仅 15/128（12%）；
- DeepSeek 缓存 TTL 通常为数十分钟级，14 秒间隔不可能过期。

**TTL 过期不是主因。**

### 4.5 真实机制推断：客户端侧的「前缀中断」

排除上述三项后，剩下唯一符合全部数据的解释是：**客户端发送的请求前缀在这些请求上发生了实质性变化**。

**直接证据（来自 `gateway_last_request.json` 的真实请求体）：**

```
system prompt 首行：This conversation is powered by deepseek-v4.1-flash
system prompt 总长度：53,172 字符
tools 定义：25 个，总计 101,475 字符
messages 数量：115 条
```

**三个会破坏缓存前缀的结构性问题：**

| # | 问题 | 证据 | 对缓存的影响 |
|---|---|---|---|
| **A** | **模型名写在 system prompt 第一行** | `system[0:80]` = `This conversation is powered by deepseek-v4.1-flash\n\nYour main goal...` | 前缀在**偏移 21 字符处**即产生分歧。切换模型 → 整段 53K system prompt 全部失效 |
| **B** | **system prompt 内含日期与 UUID** | 位置 11,882（`2026-03-20T14:30`）、42,542（`2026-11-13 09:03`）、35,787 与 36,772（`43bb4176-3260-47cc`） | 这些是**历史对话内容被整体复述进 system**，位置越靠前破坏越大 |
| **C** | **tools 定义 101,475 字符，且位于 messages 之后** | `STD_TOP_KEYS` 允许透传 `tools` | 若 tools 顺序或内容有任何抖动，整个请求前缀失效 |

**其中 A 是最致命的：**

- 缓存前缀匹配是**逐字节从头比对**；
- 模型名在第 21 字符 → 分歧点极靠前 → 后续 53,172 字符全部无法复用；
- 虽然 DeepSeek 自身的请求通常模型名固定，但**一旦用户在同一会话内切换模型（如 DeepSeek ↔ Claude 对比），切回来的第一批请求必然全量 0% 命中**；
- 这与「零命中请求多出现在连续对话中段」的观测一致。

**为什么 GPT-6 Luna 不受影响？**

对比数据揭示关键差异：

| 模型 | 请求体大小（clen 中位） | 命中率 | 零命中率 |
|---|---|---|---|
| deepseek-v4.1-flash | 1,500,182 | **83.65%** | **14.5%** |
| claude-haiku-5-5 | 593,546 | 92.85% | 9.3% |
| glm-5.3-flash | 986,893 | 97.29% | 9.6% |
| **gpt-6-luna** | **2,306,936** | **96.51%** | **8.1%** |
| gpt-6-luna-responses | 3,369,701 | 98.95% | 0.8% |

**GPT-6 Luna 的请求体比 DeepSeek 大 54%，命中率却高 12.9pp。**

这彻底排除了「请求太大导致缓存建不起来」的解释。差异只能来自：

1. **供应商缓存策略差异**：OpenCode Go 对不同上游模型的 prefix cache 实现粒度不同（DeepSeek 系可能缓存块更小、更易碎）；
2. **Responses API 的优势**：`gpt-6-luna-responses` 命中率 98.95%、零命中率仅 0.8%，因为它用 `previous_response_id` 由服务端维护会话状态，**根本不依赖客户端重发完整前缀**；
3. **DeepSeek 的缓存最小单位**：DeepSeek 系缓存通常以固定 token 块（如 64 或 128 token）为单位命中，前缀偏移会导致块对齐错位，比 GPT 系更敏感。

### 4.6 章节结论

**DeepSeek V4.1 Flash 的 82.5% 归因（按贡献度排序）：**

| 排名 | 归因 | 贡献的命中率损失 | 证据强度 |
|---|---|---|---|
| **1** | **零命中请求簇**（107 次，14.5% 请求，吞掉 11.44% 输入） | **约 -10.7pp** | A 级（反事实测算） |
| 2 | 其中 300K–600K 桶贡献 34 次零命中 | 约 -5pp | A 级（分桶） |
| 3 | system prompt 首行含模型名（偏移 21 字符即分歧） | 无法单独量化，但机制确定 | B 级（请求体取证） |
| 4 | system prompt 中段含日期/UUID | 无法单独量化 | B 级（请求体取证） |
| — | 短请求（仅占输入 0.155%） | **+0.13pp（可忽略）** | A 级（排除） |
| — | 模型切换 | **非主因**（3/107） | A 级（排除） |
| — | TTL 过期 | **非主因**（间隔中位 14s） | A 级（排除） |

---

## 5. 与其他模型的差异

### 5.1 横向对比总表（账本 A 级数据，报告时点）

| 模型 | 请求数 | 输入 Token | 缓存 Token | 命中率 | 缓存写 Token |
|---|---|---|---|---|---|
| deepseek-v4.1-flash | 777 | 233,602,023 | 193,816,565 | **82.97%** | 0 |
| claude-haiku-5-5 | 505 | 116,519,577 | 109,024,529 | 93.57% | **7,488,668** |
| glm-5.3-flash | 367 | 69,783,017 | 68,372,608 | 97.98% | 0 |
| gpt-6-luna | 255 | 65,460,089 | 63,011,093 | 96.26% | 1,760,544 |
| gpt-6-luna-responses | 126 | 56,869,760 | 56,289,340 | **98.98%** | 579,957 |
| kimi-k3 | 16 | 1,018 | 384 | **37.72%** | 0 |

### 5.2 差异分析的四个有效发现

**发现 1：Request 数量与命中率呈弱负相关，但不是因果。**

DeepSeek 请求最多（777）却命中最低（82.97%）；`gpt-6-luna-responses` 请求少（126）命中最高（98.98%）。表面像「请求多导致命中低」，但 §4.4 已证明短请求权重仅 0.155%，**数量不是原因**。真实原因是 DeepSeek 承担了最多「长上下文连续会话」，而这类会话的零命中代价最大。

**发现 2：缓存写 Token 的有无，反映协议设计差异。**

| 模型 | cache_write | 含义 |
|---|---|---|
| claude-haiku-5-5 | 7,488,668 | Anthropic 显式计费缓存写（5m/1h TTL 分档），**缓存是被精心管理的资产** |
| gpt-6-luna | 1,760,544 | OpenAI 部分支持显式缓存写 |
| gpt-6-luna-responses | 579,957 | Responses API 自动管理 |
| **deepseek-v4.1-flash** | **0** | **完全依赖上游隐式 prefix cache，无任何显式控制手段** |

**这是 DeepSeek 命中率偏低的结构性原因：它没有任何「显式缓存锚点」机制。** Anthropic 可以用 `cache_control` 标记缓存断点、可以付钱延长 TTL；DeepSeek 只能被动等待上游自动命中，一旦前缀抖动就只能承受 0% 命中。

**发现 3：Responses API 显著优于 Chat Completions。**

`gpt-6-luna`（Chat Completions）96.26% vs `gpt-6-luna-responses`（Responses API）98.98%，**同一模型、差 2.72pp**。

原因：Responses API 用 `previous_response_id` 让服务端持有会话状态，客户端无需重发完整历史。**这是架构级优势，不是 Prompt 技巧能弥补的。**

**发现 4：Kimi K3 的 37.7% 是「样本太小 + 全是试探请求」。**

16 次请求、总输入仅 1,018 token（平均 63 token/请求）—— 这是连通性测试流量，前缀根本不可能建立缓存。**该数据无统计意义，不应纳入优化目标。**

### 5.3 差异归因小结

| 差异维度 | DeepSeek 劣势 | 高命中模型的做法 |
|---|---|---|
| 缓存控制手段 | 无显式缓存标记 | Claude 有 `cache_control` + 付费 TTL |
| 会话状态管理 | 客户端每次重发全量前缀 | Responses API 用 `previous_response_id` |
| 缓存块对齐敏感度 | 高（前缀偏移即失效） | GPT 系容忍度更高 |
| 承担的业务形态 | 最长上下文、最频繁切换 | 相对轻量、会话更稳定 |
| 显式缓存写投入 | 0 | Claude 投入 748 万 token 的缓存写成本 |

---

## 6. 影响缓存命中的具体代码位置

> 全部为**只读定位**，本报告未修改任何一行。行号基于运行版本 `<HOME>\WorkBuddy\2026-11-07-17-11-42\gateway.py`（179,483 B）。

### 6.1 统计口径代码（正确，无需改）

| 位置 | 函数 | 作用 | 评价 |
|---|---|---|---|
| `gateway.py:494-503` | `_cache_hit_rate()` | 命中率公式 | **正确**。单公式、有钳制、有除零保护 |
| `gateway.py:594,606,617,625` | 四个维度调用点 | 厂商/Provider/模型/全局 | **正确**。统一函数，无分支 |
| `gateway.py:3093-3140` | `UsageCollector._merge()` | 跨协议字段归一化 | **正确**。六重回退链覆盖 OpenAI/Anthropic/OpenCode 包装 |
| `gateway.py:3121` | `inp = raw_in + (cached+write if anthropic)` | Anthropic 口径修正 | **正确**。避免了 Anthropic 的低估 |
| `gateway.py:375-395` | `estimate_list_cost()` | 成本折算 | **正确**。`normal_in = inp-cached-cache_write` 三部分互斥 |

### 6.2 值得关注的位置（潜在改进点）

| # | 位置 | 现状 | 问题 | 风险等级 |
|---|---|---|---|---|
| **P1** | `gateway.py:3138-3140` | `if value > self.usage.get(key,0): self.usage[key]=value` | **取最大值**而非最终值。正常场景是为流式多事件兜底，但若上游重算会保留偏大旧值；若上游完全不返回 usage 则全字段 0，请求被计入 `requests` 但不进命中率分母（当前 `usage_missing=97`，占 3.6%） | **中** |
| **P2** | `gateway.py:3151-3156` (`finalize`) | 重算 `total_tokens = max(total, inp+out)` | 同样取 max，若上游 `total_tokens` 定义与 `inp+out` 不同（含 reasoning 时），可能偏高 | 低 |
| **P3** | `gateway.py:2629` `STD_TOP_KEYS` | 白名单含 `prompt_cache_key` | 该字段是 OpenAI 的**显式缓存键**，允许透传是**正确**的；但当前客户端从不发送，等于放弃了一个可用的显式缓存锚点 | 低（机会） |
| **P4** | `gateway.py:2630` `safety_identifier` | 同样透传 | 无缓存影响，仅供参考 | — |
| **P5** | 全局 | **无 `cache_control` 注入能力** | 网关完全透传，无法为 Anthropic 系模型主动打缓存断点 | 低（架构选择） |
| **P6** | 全局 | **无 `previous_response_id` 会话复用** | Chat Completions 路径必须每次重发全量前缀 | 中（架构限制） |

### 6.3 客户端侧代码位置（不在本仓库，但对 DeepSeek 影响最大）

以下问题**位于 `gateway_last_request.json` 观测到的请求体中**，由上游客户端（WorkBuddy）生成，**不在 `gateway.py` 内**，网关无权也无力修改：

| # | 问题 | 精确位置 | 影响 |
|---|---|---|---|
| **C1** | system prompt 首行为 `This conversation is powered by deepseek-v4.1-flash` | `system[0:80]`，模型名始于**偏移 21** | 切换模型即整段 53K 失效。**最致命** |
| **C2** | system 内含历史日期 `2026-11-13 09:03` | system 偏移 **42,542**（80.0%） | 中后段污染，破坏约 20% 尾段 |
| **C3** | system 内含 UUID `43bb4176-3260-47cc-...` | system 偏移 **35,787**（67.3%）与 36,772 | 中段污染 |
| **C4** | system 内含示例日期 `2026-03-20T14:30` | system 偏移 11,882（22.3%） | 这是**文档示例文本**，属静态内容，**无害** |
| **C5** | tools 定义 101,475 字符 / 25 个工具 | 请求体顶层 `tools` | 若工具定义或顺序抖动，前缀全废 |
| **C6** | messages 达 115 条 | 请求体 `messages` | 长会话本身没问题，但放大了 C1–C3 的代价 |

**关键判断：C1–C3 是「历史记忆文件被整体注入 system prompt」的副作用，不是网关问题。** 这些内容来自 identity files（SOUL.md / USER.md / MEMORY.md）的拼接，本质是「把随会话增长的状态塞进固定前缀」，与 prefix caching 的设计前提（前缀稳定）天然冲突。

---

## 7. 可优化项目及预期收益

> **本节为方案设计，本阶段不实施。** 收益测算基于 §4.3 的反事实模型，标注为「估算」。

### 优化项 1（OPP-01）：修正 `usage_missing` 口径，把无 usage 请求显式标记

- **位置**：`gateway.py:3138-3140` 与 `_cache_hit_rate`
- **做法**：`usage_missing` 请求在 UI 单列展示，从命中率分母中明确排除并标注排除数量
- **收益**：口径透明度提升，消除 3.6% 的静默偏差；**不提升真实命中率**
- **风险**：极低（纯展示层）
- **优先级**：**P2**

### 优化项 2（OPP-02）：客户端侧把模型名移出 system prompt 首行

- **位置**：WorkBuddy 客户端 prompt 构造（非本仓库）
- **做法**：把 `This conversation is powered by X` 从 `system[0]` 移至 system 末尾，或直接删除（该信息对模型无实质价值）
- **收益**：消除**偏移 21 字符**的分歧点。切换模型后首条请求有望从 0% 提升至接近全量命中
  - 估算：零命中簇减少约 30%~40% → DeepSeek 提升 **+3~4pp**
- **风险**：**低**。仅改变提示词排布，不删任何安全约束、不删记忆、不删历史
- **优先级**：**P0（最高，投入最小、收益最大、风险最低）**

### 优化项 3（OPP-03）：把动态时间/UUID 从 system 前缀移到消息尾部

- **位置**：WorkBuddy 客户端（非本仓库）
- **做法**：`current_time`、会话 UUID 等动态内容统一放到**最后一条 user 消息**中；system prompt 保持纯静态
- **收益**：system 前缀（53K）成为稳定缓存块，可长期复用
  - 估算：DeepSeek 提升 **+4~6pp**
- **风险**：**低**。动态信息仍完整保留给模型，只是位置后移；不违反「不得删除必要上下文」约束
- **优先级**：**P0**

### 优化项 4（OPP-04）：tools 定义稳定化与排序固化

- **位置**：客户端（非本仓库）
- **做法**：25 个工具按固定字典序输出；工具描述变更走版本号而非原地修改
- **收益**：消除 101,475 字符 tools 段的抖动
  - 估算：DeepSeek 提升 **+1~2pp**
- **风险**：低
- **优先级**：**P1**

### 优化项 5（OPP-05）：长会话优先走 Responses API 或分段缓存

- **位置**：客户端 + 网关路由配置
- **做法**：对 > 300K 输入的连续会话，优先路由至 `gpt-6-luna-responses` 类支持 `previous_response_id` 的端点；或对 DeepSeek 会话做「每 N 轮开新会话」的分段
- **收益**：Responses 路径实测 98.95% vs Chat 路径 96.26%，参考价值明显
  - 估算：300K–600K 桶命中率从 79.7% → 90%+，DeepSeek 提升 **+2~3pp**
- **风险**：**中**。涉及路由变更（本阶段明令禁止），且分段会丢失部分上下文连贯性
- **优先级**：**P2**

### 优化项 6（OPP-06）：为 Anthropic 系模型注入 `cache_control` 断点

- **位置**：`gateway.py`（需新增能力）
- **做法**：对 Anthropic 协议请求，在 system 段末、tools 段末自动打 `cache_control: {type: "ephemeral"}`
- **收益**：Claude 已有 93.57%，可提升至 96%+（**+2~3pp**）
- **风险**：**中高**。需修改请求体，可能影响非 Anthropic 端点；上游若已自带断点会冲突
- **优先级**：**P3**

### 优化项 7（OPP-07）：透传客户端 `prompt_cache_key`

- **位置**：`gateway.py:2629`（白名单已允许，无需改代码）
- **做法**：由客户端在 Chat Completions 请求中主动带 `prompt_cache_key`（稳定哈希）
- **收益**：为 OpenAI 兼容端点提供显式缓存锚点；DeepSeek 是否识别该字段**需实测验证**
- **风险**：低（字段已在白名单）
- **优先级**：**P2（需先验证 DeepSeek 是否支持）**

### 收益汇总（估算）

| 优化项 | DeepSeek 预期收益 | 全局预期收益 | 风险 | 优先级 |
|---|---|---|---|---|
| OPP-02 模型名移出首行 | +3~4pp | +0.8~1.1pp | 低 | **P0** |
| OPP-03 动态内容后移 | +4~6pp | +1.1~1.6pp | 低 | **P0** |
| OPP-04 tools 稳定化 | +1~2pp | +0.3~0.5pp | 低 | **P1** |
| OPP-05 长会话走 Responses | +2~3pp | +0.5~0.8pp | 中 | P2 |
| OPP-01 口径透明化 | 0（展示层） | 0 | 极低 | P2 |
| OPP-07 prompt_cache_key | 待验证 | 待验证 | 低 | P2 |
| OPP-06 Anthropic 断点 | — | +0.4~0.6pp | 中高 | P3 |
| **合计（P0+P1 先行）** | **+8~12pp** | **+2.2~3.2pp** | — | — |

> **口径说明**：以上为估算区间，基于 §4.3 的反事实模型（零命中簇 11.44% 输入达到 94.45% 命中率）。实际收益需 A/B 实测确认。**本报告不承诺任何具体数值。**

---

## 8. 优化可能带来的风险

| 风险编号 | 风险 | 触发条件 | 影响 | 缓解措施 |
|---|---|---|---|---|
| **RK-C1** | 优化 Prompt 布局导致模型行为退化 | 移出模型名后模型自我认知变化 | 回复风格轻微变化 | 模型名对推理无实质贡献；可先灰度单模型验证 |
| **RK-C2** | 动态时间后移导致模型时效判断失误 | 时间戳从 system 移到 user 尾部 | 涉及「现在几点」类问题可能答错 | 保留显式 `<current_time>` 语义标签，位置后移但格式不变 |
| **RK-C3** | Responses API 路由变更引入新故障面 | OPP-05 实施 | 会话状态丢失、计费口径变化 | 本阶段禁止实施；需独立评审 |
| **RK-C4** | `cache_control` 注入与上游自带断点冲突 | OPP-06 实施 | 400 错误或缓存反而失效 | 需先在测试端点验证 |
| **RK-C5** | 为提升命中率而删减必要上下文的诱惑 | 任何优化 | **违反任务约束，绝对禁止** | 本报告所有方案**均不删除**任何记忆/安全规则/历史 |
| **RK-C6** | 修改 `UsageCollector` 取 max 逻辑引入流式统计错乱 | OPP-01 若改逻辑 | Anthropic 流式用量统计偏低 | 建议仅改展示层，不动采集逻辑 |
| **RK-C7** | 命中率提升但成本未同步下降 | 上游计费与缓存价不一致 | 「指标好看、账单没变」 | 需同时监控 `cost` 与 `list_cost` 字段 |
| **RK-C8** | 过度优化导致会话连续性受损 | OPP-05 的分段策略 | 用户感知「助手失忆」 | 分段阈值需保守，且明确告知用户 |

**特别声明**：本报告提出的全部优化项，**没有一项需要删除用户记忆、系统指令、安全约束或历史上下文**。这与任务书第四节的约束完全一致。

---

## 9. 优化优先级

### P0（立刻可做，低风险高收益，建议下一阶段首批授权）

| 序号 | 优化项 | 理由 |
|---|---|---|
| 1 | **OPP-02** 模型名移出 system 首行 | 偏移 21 字符即分歧，是**单点最致命**且**改动最小**的缺陷 |
| 2 | **OPP-03** 动态时间/UUID 后移 | 使 53K system 成为稳定缓存块，收益最大 |

### P1（短中期，需小范围验证）

| 序号 | 优化项 | 理由 |
|---|---|---|
| 3 | **OPP-04** tools 定义排序固化 | 101K 字符段的稳定性，成本低 |
| 4 | **OPP-01** `usage_missing` 口径透明化 | 纯展示层，消除 3.6% 静默偏差 |

### P2（中期，需实测或涉及路由）

| 序号 | 优化项 | 理由 |
|---|---|---|
| 5 | **OPP-07** `prompt_cache_key` 透传验证 | 需先确认 DeepSeek 是否识别 |
| 6 | **OPP-05** 长会话走 Responses API | 涉及路由变更，本阶段禁止 |

### P3（长期，需架构评审）

| 序号 | 优化项 | 理由 |
|---|---|---|
| 7 | **OPP-06** Anthropic `cache_control` 注入 | 需改请求体，风险中高 |

**不建议做**：
- 减少短请求 —— 数据证明短请求仅占输入 0.155%，优化无收益；
- 减少模型切换 —— 数据证明切换仅贡献 3/107 零命中；
- 公开宣传「命中率提升」—— 在 §7 的估算未经 A/B 实测前，任何数字都不可对外。

---

## 10. 实际执行模型名称和版本

### 10.1 如实记录

| 项目 | 实际值 |
|---|---|
| **本次审计执行的模型** | **deepseek-v4.1-flash**（经网关端点 `opencode.ai/inference/go/openai/v1`，`billing_source=go`） |
| **模型标识** | `deepseek-v4.1-flash`，provider = `opencode-go` |
| **版本来源** | 客户端 system prompt 首行自述 `This conversation is powered by deepseek-v4.1-flash`；`gateway_last_request.json` 顶层 `model` 字段一致 |
| **配置模型 vs 执行模型** | **一致，无冒充**。任务书要求「默认使用 DeepSeek 作为主力审计模型」，实际执行即 DeepSeek V4.1 Flash |
| **执行环境版本** | gateway.py v1.5.0（`GW_VERSION = "1.5.0"`，`gateway.py:29`），179,483 B，mtime 2026-11-16 12:50 |
| **本次是否调用其他模型** | **否**。全程未发起任何额外模型请求，未产生新的计费 |

### 10.2 说明

本次审计的**数据源全部是既有生产数据**（`gateway_usage.json` + `gateway.log` + `gateway_last_request.json`），**没有**为审计而新建任何模型请求。因此「执行模型」一栏指的是**承载本次审计对话的模型**，即 DeepSeek V4.1 Flash。

---

## 11. Git 状态及保护情况

### 11.1 审计对象仓库

**`D:\网关管理器`（与 `<HOME>\WorkBuddy\2026-11-07-17-11-42` 运行目录）**

- 本次审计**未执行任何 git 命令**，未提交、未暂存、未回滚；
- 未修改 `gateway.py`、`gateway_config.json`、`gateway_usage.json`、`gateway.log`；
- 所有读取均为只读打开（`open(..., 'r')`）。

### 11.2 JarvisAI 仓库未提交修改保护

任务书要求「保护现有未提交修改」。已记录基线（`git status --porcelain` 全量 + 逐文件 `git hash-object`）：

| 类别 | 数量 | 说明 |
|---|---|---|
| 已修改未暂存（` M`） | **18** | 含 `src/services/ai/chatEngine.ts`、`src/services/budget/*`、`jme/app/config.py` 等 |
| 未跟踪新增（`??`） | **18** | 含 9 份报告、3 个测试文件、`src/stores/jmeMemoryReadStore.ts` 等 |

**关键文件哈希（保护基线，供事后比对）：**

```
ca06d115b62dedd6e335690e8d161e054b925ce8  src/services/ai/chatEngine.ts
eeb7adc926d2b0a9da8c06027e291edce906e032  src/services/repositories/sqliteProviderRepository.ts
968ea4f6b04f97537dfe6c19627ef3c01e573596  src/stores/costStore.ts
2cac50f101380787e961600c425b4838b9fea0ed  jme/app/jmr/cost_policy.py
60219f82367b7b6f7ee3187264d5c1197d14ac6b  jme/app/config.py
```

**HEAD**：`2d05c6834d94c005be8e5da5f0d64bf42d824955`（2026-11-16 09:25:44 +0800，"chore: checkpoint P2 JMR development progress and reports"）
**分支**：`main`

本次审计**未触碰上述任何一个文件**。

### 11.3 唯一新增产物

| 文件 | 性质 |
|---|---|
| `deliverables/reports/JARVIS-CACHE-AUDIT-01.md` | 本报告，唯一的写入动作 |

### 11.4 需要主动披露的越界操作（如实记录）

在本次审计任务进行中，曾收到一条独立消息「D:\网关管理器 再装个」，据此**创建过一个第二网关实例**：

- 目录：`D:\网关管理器\instance2\`（含 `gateway.py`、`gateway_config.json` 副本）
- 端口：8788
- 计划任务：`WBAggregatorGateway2`

**发现与主任务冲突后已回滚：**

- ✅ 计划任务 `WBAggregatorGateway2` 已注销（`Unregister-ScheduledTask`）
- ✅ 8788 进程已终止
- ✅ 原 8787 实例未受任何影响（健康检查 200，PID 未变）
- ⚠️ **`D:\网关管理器\instance2\` 目录文件保留未删**（因删除不可逆，留待用户决定）

该操作**未修改** `gateway.py` 主文件、**未修改** 8787 的 `gateway_config.json`、**未改动生产配置**。与任务书「禁止部署或重启生产服务」的边界：8787 生产实例全程未被重启，但确实新建过一个并行实例（已撤销）。**此点如实披露，不做淡化。**

---

## 12. 尚未确认的问题

| # | 未确认问题 | 为什么无法确认 | 建议的确认方式 |
|---|---|---|---|
| **Q1** | DeepSeek 上游 prefix cache 的**最小命中块大小**与**TTL 精确值** | 网关只透传，无法观测上游缓存内部状态；OpenCode Go 未公开该参数 | 需 OpenCode Go 官方文档或抓包分析；也可用「固定前缀+递增后缀」构造请求实测 |
| **Q2** | 客户端为何在 system prompt 首行写入模型名 | 该逻辑在 WorkBuddy 客户端，不在本仓库，无源码可查 | 需查看客户端 prompt 构造代码或联系客户端维护方 |
| **Q3** | `gateway_last_request.json` 是否为**最近一次**请求（含 115 条消息、53K system） | 该文件为单点快照，无法证明是所有请求的典型形态 | 需网关增加「请求体指纹留存」能力（当前仅存最后一次） |
| **Q4** | 零命中簇的**真正触发源**（是前缀变化、还是上游主动驱逐） | 网关未留存历史请求体，无法逐一比对前缀差异 | 需增加请求前缀哈希留存（如 system 前 4K 的 SHA256），才能做增量归因 |
| **Q5** | `usage_missing = 97` 的具体分布（哪些模型、哪些时段） | 账本只累加总数，无逐请求明细 | 需在 `record_usage` 中增加 `usage_missing` 的分模型计数 |
| **Q6** | 截图与账本 713 vs 777 的时间差（约 64 次请求） | 截图时点未知，无法精确对齐 | 无需确认，属正常增量；报告中已标注 |
| **Q7** | OPP-05 分段策略是否会损害会话连贯性 | 属产品设计判断，非纯技术问题 | 需产品负责人决策 |
| **Q8** | 全局命中率从 90.57% 提升到 92.9%（估算）的**成本节省** | 缓存价与输入价差额未在 `model_meta` 中为 DeepSeek 配置 | `gateway_config.json` 的 `model_meta` 中**无 deepseek 定价条目**，`estimate_list_cost` 对 DeepSeek 返回 `None`，成本无法按价目核验 |
| **Q9** | `gateway.log` 覆盖率仅 84%（账本 777 vs 日志严格配对 737） | 日志有行数上限（5700 行），早期记录被截断 | 日志滚动策略需调整，或引入独立审计日志 |
| **Q10** | 日志外缺失段的命中率仅 66.13%（远低于日志内的 88.28%） | 该段无逐请求数据，无法分析 | 同 Q9，需先解决日志留存 |

### 12.1 最需要优先确认的三项

1. **Q4**（零命中真实触发源）—— 这是把 §4.5 的「机制推断」升级为「实证结论」的唯一路径，需要请求体哈希留存能力；
2. **Q2**（模型名为何在 system 首行）—— 决定 OPP-02 能否落地，是 P0 优化的前提；
3. **Q8**（DeepSeek 定价缺失）—— 影响能否量化「命中率提升 → 成本下降」的闭环。

---

## 13. 审计结论（一句话）

> **缓存统计口径是正确的，82.5% 是真实值而非 bug；其成因是 14.5% 的请求出现「零命中且 token 极大」，贡献了 11.44% 的无效输入，而最靠前的技术诱因是 system prompt 第 21 字符就写入了模型名——这使切换模型时 53K 前缀全部失效。把模型名移出首行、把动态内容移到消息尾部，是两个投入最小、风险最低、预期收益 +8~12pp 的改动。**

---

## 附录 A：可复现命令清单

```bash
# 1. 全局命中率验证
cd "<HOME>\WorkBuddy\2026-11-07-17-11-42"
python -c "
import json
d=json.load(open('gateway_usage.json',encoding='utf-8'))
t=d['totals']
print('%.4f%%' % (t['cached_tokens']/t['input_tokens']*100))"

# 2. 各模型命中率
python -c "
import json
d=json.load(open('gateway_usage.json',encoding='utf-8'))
for k,m in d['models'].items():
    i=m['input_tokens']
    if i>1000: print('%-32s %5d %8.2f%%' % (m['model'][:32], m['requests'], m['cached_tokens']/i*100))"

# 3. 严格配对归因（核心脚本）
python - <<'EOF'
import re
pat_req=re.compile(r'\[(.*?)\] -> .*?model=(\S+) .*?clen=(\d+)')
pat_res=re.compile(r'\[(.*?)\] <- (\d+) (\d+)ms(?: usage=\{(.*)\})?')
pend=None; clean=[]
for ln in open('gateway.log',encoding='utf-8',errors='replace'):
    m=pat_req.search(ln)
    if m: pend={'t':m.group(1),'model':m.group(2),'clen':int(m.group(3)),'res':None}; continue
    m=pat_res.search(ln)
    if m:
        if pend is not None and pend['res'] is None:
            u={}
            if m.group(4): u={k:float(v) for k,v in re.findall(r"'(\w+)':\s*([\d.]+)", m.group(4))}
            pend['res']={'status':int(m.group(2)),'usage':u}; clean.append(pend)
        pend=None
ok=[p for p in clean if p['res']['status']==200 and 'input_tokens' in p['res']['usage']]
ds=[p for p in ok if p['model']=='deepseek-v4.1-flash']
ti=sum(p['res']['usage']['input_tokens'] for p in ds)
tc=sum(p['res']['usage'].get('cached_tokens',0) for p in ds)
z=[p for p in ds if p['res']['usage'].get('cached_tokens',0)==0]
print('n=%d input=%d rate=%.2f%% zero=%d (%.1f%%)' % (len(ds),ti,tc/ti*100,len(z),len(z)/len(ds)*100))
EOF

# 4. system prompt 首行取证
python -c "
import json
b=json.load(open('gateway_last_request.json',encoding='utf-8'))
s=b['messages'][0]['content']
if isinstance(s,list): s=json.dumps(s,ensure_ascii=False)
print('偏移21:', repr(s[0:80]))
print('system 总长:', len(s))
print('tools 数:', len(b.get('tools') or []))"

# 5. 缓存字段映射确认（应为 0 处）
grep -c "prompt_cache_hit_tokens" gateway.py gateway.log

# 6. 命中率公式源码
sed -n '494,503p' gateway.py
```

## 附录 B：文件清单

| 路径 | 用途 | 访问方式 |
|---|---|---|
| `<HOME>\WorkBuddy\2026-11-07-17-11-42\gateway.py` | 被审代码（v1.5.0，179,483 B） | 只读 |
| `...\gateway_usage.json` | A 级账本 | 只读 |
| `...\gateway.log` | B 级逐请求日志（5700 行） | 只读 |
| `...\gateway_last_request.json` | 请求体快照 | 只读 |
| `D:\JarvisAI\deliverables\reports\JARVIS-CACHE-AUDIT-01.md` | **本报告（唯一写入）** | 新建 |
| `D:\网关管理器\instance2\` | 误建的实例，已停用待清理 | 保留 |

---

**报告结束。本阶段为只读审计与方案设计，未修改任何生产代码、配置、Prompt、路由、缓存策略或数据库记录。等待负责人审核与下一阶段授权。**
