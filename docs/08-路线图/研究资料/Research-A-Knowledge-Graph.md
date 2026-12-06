# Research-A：知识图谱源码研究（Graphiti / Cognee）

> 角色：Agent A（kg-researcher）｜性质：只读源码研究，未修改任何生产代码/数据库/环境变量/Git 状态
> 研究对象：① https://github.com/getzep/graphiti ② https://github.com/topoteretes/cognee

---

## 0. 取证方法与基线

| 项 | 内容 | 标签 |
|---|---|---|
| 取证通道 | `api.github.com`（匿名 + 后期 `gh auth token` 认证：元信息/许可证/release/tags/HEAD/`git/trees`/`contents`）、`codeload.github.com/.../tar.gz/refs/heads/main`（完整源码 tarball）、`cdn.jsdelivr.net/gh/<r>@main/<path>` + `data.jsdelivr.com/v1/package/gh/<r>@main`（cognee 单文件与文件树） | [实测结果] |
| GitHub API 状态 | 阶段①匿名：元信息查询成功（HTTP 200），随后 `core` 配额耗尽（remaining=0/60，reset 17:46），trees/contents 不可用。阶段②认证（`gh auth token`，limit 5000/h）：`/repos/topoteretes/cognee` 200、`/license` 200（Apache-2.0）、`/releases/latest` 200（v1.6.7）、`/commits/main` 200（HEAD `8853378eae...`）、`/git/trees/main?recursive=1` 200（**6152 entries、truncated=False**）、`/contents/cognee?ref=main` 200（24 项） | [实测结果] |
| **owner 拼写异常澄清** | 团队通报的「`/repos/topotertetes/cognee` 返回 404」「trees 返回空清单」「contents 返回 404」经本 Agent 认证 API 复核：根因是 owner **拼写笔误**——正确为 `topoteretes`（`t-o-p-o-t-e-r-e-t-e-s`），误写为 `topotertetes`。用正确 owner 时上述端点全部 HTTP 200 且返回正常数据；拼错 owner 时 `/repos/topotertetes/cognee` 确为 404「Not Found」。token 仅在 shell 变量内流转，未打印/未写入任何文件 | [实测结果] |
| raw.githubusercontent.com | 实测可连但极慢（`curl --max-time 15` 仅收到 10968/20885 字节即超时），未作为主通道 | [实测结果] |
| 源码缓存 | 自有目录 `<HOME>/AppData/Local/Temp/kg-a/`（Git Bash 视角 `/tmp/kg-a/`）；两项目 codeload tarball（`refs/heads/main`）均已下载解压（`getzep_graphiti/`、`topoteretes_cognee/` 5175 文件），cognee 关键文件另经 jsDelivr 读取并与 tarball 交叉校验 | [实测结果] |
| 下载对应分支 | 两仓库默认分支均为 `main`（codeload 用 `refs/heads/main`） | [实测结果] |
| 版本核对 | 见各项目 ① 节（API `releases/latest`、`tags`、`commits/HEAD` 返回值） | [实测结果] |
| 核实时间 | 2026-11-12（环境当日） | [实测结果] |

**证据标签约定**：`[源码证据]` 必须给出「GitHub 仓库 URL + 文件路径:行号 + 具体标识符」；`[实测结果]` 为本次真实命令输出；`[项目文档]` 为仓库内 README/文档原文；`[架构建议]` 为结合 JarvisAI 约束的推断；`[未验证]` 为源码/文档/实测均无法取证；`[风险]` 为二次开发或合规风险提示。
**取证纪律**：行号均来自本次实际读取的 `main` 分支文件；凡无法取证的结论一律写 `[未验证]`，不推测、不编造路径/类名/许可证。

---

# 第一部分：Graphiti（getzep/graphiti）

## ① 官方仓库信息与默认分支/最新稳定版本 [实测结果]

- 仓库 URL：https://github.com/getzep/graphiti
- 默认分支：`main`（API `default_branch` 字段）
- 最新 release：`v0.31.2`，发布于 2026-10-20T17:25:21Z，release name「v0.31.2 - update certifi to mitigate eMudhra compromise」
- 最近 tags：`v0.31.2, v0.31.1, v0.31.0, v0.30.2, v0.30.0, v0.30.0pre5, v0.30.0pre4, v0.30.0pre3`
- `pyproject.toml` 内 `version = "0.31.2"`、`name = "graphiti-core"`、`description = "A temporal graph building library"` [源码证据] https://github.com/getzep/graphiti ｜ `pyproject.toml:3-5` ｜ `name`/`version`/`description`
- 下载时刻 `main` HEAD：`ebef986a0b2360211b65751c111cacb4a7d790eb`（commit message「@Bensonluo has signed the CLA in getzep/graphiti#2143」，2026-11-11T01:25:27Z）
- `pushed_at` 2026-11-11T01:25:29Z，`created_at` 2024-08-08T22:08:30Z，stars 32770，open_issues 558
- 定位：「Build Real-Time Knowledge Graphs for AI Agents」；论文见 README:92「Zep: A Temporal Knowledge Graph Architecture」(arxiv 2501.13956) [项目文档] https://github.com/getzep/graphiti ｜ `README.md:92`

## ② LICENSE 类型（读 LICENSE 原文关键条款）[源码证据]

- API `license.spdx_id = "Apache-2.0"`、`license.name = "Apache License 2.0"` [实测结果]
- `pyproject.toml:9` 明确 `license = "Apache-2.0"` [源码证据] https://github.com/getzep/graphiti ｜ `pyproject.toml:9` ｜ `license`
- 仓库根 `LICENSE` 为 Apache License Version 2.0, January 2004 全文，首行「Apache License / Version 2.0, January 2004」[源码证据] https://github.com/getzep/graphiti ｜ `LICENSE:1-2`
- 关键条款（原文摘录）：

```
LICENSE:66-71  2. Grant of Copyright License. Subject to the terms and conditions of
               this License, each Contributor hereby grants to You a perpetual,
               worldwide, non-exclusive, no-charge, royalty-free, irrevocable
               copyright license to reproduce, prepare Derivative Works of,
               publicly display, publicly perform, sublicense, and distribute the
               Work and such Derivative Works in Source or Object form.
LICENSE:73-87  3. Grant of Patent License. ... irrevocable (except as stated in this
               section) patent license to make, have made, use, offer to sell, sell ...
               If You institute patent litigation ... any patent licenses granted to
               You under this License for that Work shall terminate ...
LICENSE:89-104 4. Redistribution. You may reproduce and distribute copies of the
               Work or Derivative Works ... provided that You meet the following
               conditions: (a) give any other recipients ... a copy of this License;
               (b) cause any modified files to carry prominent notices stating that
               You changed the files; (c) retain ... all copyright, patent,
               trademark, and attribution notices ...
```
[源码证据] https://github.com/getzep/graphiti ｜ `LICENSE:66-104` ｜ `Grant of Copyright License` / `Grant of Patent License` / `Redistribution`
- 第 7 节 `Disclaimer of Warranty`（`LICENSE:143-145`，「on an "AS IS" BASIS」）、第 8 节 `Limitation of Liability`（`LICENSE:153`、`LICENSE:162`，含「other commercial damages or losses」）[源码证据] https://github.com/getzep/graphiti ｜ `LICENSE:143-162`
- 结论：Apache-2.0，允许商用、允许修改/衍生、允许再分发；义务为保留 LICENSE 副本、修改文件加显著声明、保留原始版权/专利/商标/署名、NOTICE 处理；含专利授权及专利诉讼终止条款。[源码证据] + [架构建议]
- 补充：仓库另有 `Zep-CLA.md`（贡献者许可协议），仅影响向官方仓库贡献代码，不影响作为第三方使用本仓库代码。[项目文档] https://github.com/getzep/graphiti ｜ `Zep-CLA.md`
- **CLA 专利条款**：`Zep-CLA.md` 含贡献者专利授权与专利报复条款（来源：license-auditor 的 `License-Audit.md` 实测 + 主 Agent 复核确认；本 Agent 未逐行读取该 CLA 原文 → 具体条款措辞 [未验证]）。该 CLA 约束的是**向官方仓库贡献代码**的贡献者，不是下游使用者；但若 JarvisAI 计划向 Graphiti 上游回贡代码，需评估该专利授权义务。[风险] + [项目文档]（转述 license-auditor 实测）
- **无 NOTICE 文件**：Graphiti 仓库根目录无 `NOTICE.md`、文件树无 `.gitmodules` / vendor 目录（来源：license-auditor 实测），故 Apache §4(d) 的 NOTICE 保留义务对本仓库无实体对象；与 cognee 存在 `NOTICE.md` 形成对比。[项目文档]（转述 license-auditor 实测）+ [架构建议]

## ③ 项目目录结构 [源码证据]

顶层（实读 `ls -la`）：`graphiti_core/`（核心库）、`server/`（graph_service HTTP 服务）、`mcp_server/`（MCP 服务）、`examples/`（quickstart/podcast/ecommerce/langgraph-agent 等）、`tests/`、`spec/`、`signatures/`、`images/`、`pyproject.toml`、`uv.lock`、`Dockerfile`、`docker-compose.yml`、`LICENSE`、`README.md`、`AGENTS.md`、`CLAUDE.md`、`CONTRIBUTING.md`、`Makefile`。[源码证据] https://github.com/getzep/graphiti ｜ 仓库根目录

`graphiti_core/` 子模块（实读 `find graphiti_core -type f -name "*.py"`）：
- `graphiti.py`（主编排/入口）、`nodes.py`、`edges.py`、`graphiti_types.py`、`graph_queries.py`、`helpers.py`、`errors.py`、`decorators.py`、`tracer.py` [源码证据] 同上 ｜ `graphiti_core/*.py`
- `driver/`：`driver.py`（`GraphDriver`/`GraphProvider` 抽象）、`neo4j_driver.py`、`falkordb_driver.py`、`kuzu_driver.py`、`neptune_driver.py`，以及 `driver/operations/`、`driver/neo4j|falkordb|kuzu|neptune/operations/`（各后端 Cypher/查询适配）、`driver/search_interface/search_interface.py`、`driver/query_executor.py` [源码证据] 同上 ｜ `graphiti_core/driver/`
- `models/nodes/node_db_queries.py`、`models/edges/edge_db_queries.py`（各后端 save/return 查询模板）[源码证据] 同上 ｜ `graphiti_core/models/`
- `llm_client/`（openai/anthropic/gemini/groq/azure/gliner2/jev 等客户端 + `config.py`/`cache.py`/`token_tracker.py`）、`embedder/`（openai/azure/gemini/voyage）、`cross_encoder/`（bge/openai/gemini reranker）[源码证据] 同上 ｜ `graphiti_core/llm_client/`、`graphiti_core/embedder/`、`graphiti_core/cross_encoder/`
- `prompts/`：`extract_nodes.py`、`extract_edges.py`、`extract_nodes_and_edges.py`、`dedupe_nodes.py`、`dedupe_edges.py`、`summarize_nodes.py`、`summarize_sagas.py`、`models.py`、`lib.py` [源码证据] 同上 ｜ `graphiti_core/prompts/`
- `search/`：`search.py`（编排）、`search_utils.py`（各检索实现 + `rrf`）、`search_config.py`、`search_config_recipes.py`、`search_filters.py`、`search_helpers.py` [源码证据] 同上 ｜ `graphiti_core/search/`
- `utils/maintenance/`：`node_operations.py`、`edge_operations.py`、`temporal_edge_utils.py`、`dedup_helpers.py`、`combined_extraction.py`、`bulk_utils.py`（在 `utils/` 下）、`community_operations.py`、`graph_data_operations.py`、`dangling_endpoints.py` [源码证据] 同上 ｜ `graphiti_core/utils/`
- `utils/maintenance/` 与 `driver/*/operations/` 中大量同名 `*_ops.py`，是「算法层 + 后端查询层」双分层结构。[源码证据] + [架构建议]

## ④ 核心数据模型 [源码证据]

Graphiti 是**属性图**，节点基类 `Node`(Pydantic `BaseModel`)，边基类 `Edge`。三类核心节点/边：

**(a) `Node` 基类**（`graphiti_core/nodes.py:93-100`）：`uuid`、`name`、`group_id`（图分区）、`labels`、`created_at`（`default_factory=utc_now()`，系统写入时间）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:93-98` ｜ `class Node`

**(b) `EpisodicNode`**（`graphiti_core/nodes.py:318-332`）：`source: EpisodeType`、`source_description`、`content`（原始 episode 数据）、`valid_at`（「datetime of when the original document was created」）、`entity_edges: list[str]`（本 episode 引用的实体边 uuid 列表）、`episode_metadata`。`EpisodeType` 枚举（`nodes.py:54-77`）含 `message/json/text/fact_triple`。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:318-332` ｜ `class EpisodicNode`

**(c) `EntityNode`**（`graphiti_core/nodes.py:499-504`）：`name_embedding`（名称向量）、`summary`（邻边区域摘要）、`attributes`（按 label 定义的附加属性）。方法 `generate_name_embedding`（`nodes.py:506-515`，对 `name` 调 embedder）、`get_by_names`（`nodes.py:634-672`，按 `group_id + name` 精确匹配）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:499-504` ｜ `class EntityNode`

**(d) `EntityEdge`——双时间语义核心**（`graphiti_core/edges.py:263-290`）：

```python
edges.py:263  class EntityEdge(Edge):
edges.py:264      name: str = Field(description='name of the edge, relation name')
edges.py:265      fact: str = Field(description='fact representing the edge and nodes that it connects')
edges.py:266      fact_embedding: list[float] | None = ...
edges.py:267      episodes: list[str] = Field(default=[], description='list of episode ids that reference these entity edges')
edges.py:271      expired_at: datetime | None = Field(default=None, description='datetime of when the node was invalidated')
edges.py:274      valid_at: datetime | None = Field(default=None, description='datetime of when the fact became true; ...')
edges.py:281      invalid_at: datetime | None = Field(default=None, description='datetime of when the fact stopped being true; ...')
edges.py:285      reference_time: datetime | None = Field(default=None, description='reference timestamp from the episode that produced this edge')
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/edges.py:263-290` ｜ `class EntityEdge` 及 `valid_at`/`invalid_at`/`expired_at`/`reference_time`/`episodes` 字段

- `Edge` 基类含 `created_at: datetime`（`edges.py:49-54`）= 系统记录时间（该事实何时被写入图谱）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/edges.py:49-54` ｜ `class Edge.created_at`
- **双时间语义（重点结论）**：
  - **事实有效区间（valid time）**：`valid_at`（事实开始为真）~ `invalid_at`（事实不再为真），描述现实世界里事实的有效期；由 LLM 从 episode 文本抽取（`edge_operations.py:786` `_extract_edge_timestamps`，「Extract valid_at / invalid_at timestamps for an edge via a lightweight LLM call」）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/edge_operations.py:786-793` ｜ `_extract_edge_timestamps`
  - **系统记录时间（transaction/ingestion time）**：`created_at`（写入时刻）+ `expired_at`（系统把该边标记为「已被新事实取代/失效」的时刻，由 `_apply_temporal_invalidation` 在 `now` 写入）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/edge_operations.py:724-742` ｜ `_apply_temporal_invalidation`
  - 二者分离的直接证据：`SagaNode` 注释（`nodes.py:912-916`）明确区分「`last_summarized_at` is the ingestion-time filter watermark」与「`last_summarized_episode_valid_at` ... carries the episode-time semantics」。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:907-916` ｜ `class SagaNode`
  - `EpisodicNode` 同样双时间：`created_at=now`（系统摄入时间）与 `valid_at=reference_time`（原始事件时间），见 `graphiti.py:1451-1460` 构造处。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/graphiti.py:1448-1460` ｜ `add_episode` 内 `EpisodicNode(...)`

**(e) 其他节点/边**：`CommunityNode`（`nodes.py:727-729`，社区摘要 + name_embedding）、`SagaNode`（`nodes.py:907-920`，多 episode 叙事聚合）、`EpisodicEdge`（`edges.py:143`，`MENTIONS` 边，连接 Episodic→Entity，来源追溯）、`CommunityEdge`、`HasEpisodeEdge`、`NextEpisodeEdge`（见 `edges.py` 与 `driver/*/operations/` 同名 ops 文件）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:727`、`graphiti_core/nodes.py:907`、`graphiti_core/edges.py:143`

## ⑤ 核心执行流程（入口到落库的调用链）[源码证据]

主入口 `Graphiti.add_episode()`（`graphiti_core/graphiti.py:1334-1586`），docstring（`graphiti.py:1404-1413`）自述步骤「node extraction, edge extraction, deduplication, and database updates. It also handles embedding generation and edge invalidation」，并强调「each episode is added sequentially and awaited before adding the next one」。实际调用链（逐行）：

1. `graphiti.py:1430` `_resolve_request_scope(group_id)` → 请求级 driver/clients（避免并发串库，注释指向 issue #1676）
2. `graphiti.py:1435-1445` `retrieve_episodes(...)` → 取最近 `RELEVANT_SCHEMA_LIMIT` 条历史 episode 作上下文
3. `graphiti.py:1448-1460` 构造 `EpisodicNode(created_at=now, valid_at=reference_time)`
4. `graphiti.py:1471-1478` `extract_nodes(...)` → LLM 抽取实体
5. `graphiti.py:1480-1486` `resolve_extracted_nodes(...)` → 实体消歧/去重（返回 `nodes, uuid_map`）
6. `graphiti.py:1493-1505` `_extract_and_resolve_edges(...)`（内部 `extract_edges` @`graphiti.py:945`、`resolve_extracted_edges` @`graphiti.py:973`）→ 关系抽取 + 矛盾/失效处理，返回 `resolved_edges, invalidated_edges, new_edges`
7. `graphiti.py:1507` `entity_edges = resolved_edges + invalidated_edges`（**失效边不删除，保留入图**）
8. `graphiti.py:1511-1518` `extract_attributes_from_nodes(...)` → 节点属性/摘要（仅传 `new_edges` 避免重复事实）
9. `graphiti.py:1521-1531` `_process_episode_data(...)` → `build_episodic_edges(...)`（`graphiti.py:1031`）生成 `MENTIONS` 边、把 `entity_edges` uuid 回写 episode（`graphiti.py:1033`）、`add_nodes_and_edges_bulk(...)`（`graphiti.py:1037-1044`）批量落库
10. `graphiti.py:1533-1549` 可选 `update_community(...)`（社区更新）
11. `graphiti.py:1574-1581` 返回 `AddEpisodeResults(episode, episodic_edges, nodes, edges, communities, community_edges)`
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/graphiti.py:1334-1586` ｜ `Graphiti.add_episode`

批量入口 `Graphiti.add_episode_bulk()`（`graphiti.py:1588`）走 `utils/bulk_utils.py` 的 `extract_nodes_and_edges_bulk`、`dedupe_nodes_bulk`、`dedupe_edges_bulk`、`retrieve_previous_episodes_bulk`。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/graphiti.py:1588`、`graphiti_core/utils/bulk_utils.py:107,263,388,504` ｜ `add_episode_bulk` 等

## ⑥ 关键实现文件（文件路径:行号 + 标识符 + 真实摘录）[源码证据]

| # | 文件路径:行号 | 标识符 | 作用 |
|---|---|---|---|
| 1 | `graphiti_core/nodes.py:93-98` | `class Node` | 节点基类/双时间中的 `created_at` |
| 2 | `graphiti_core/nodes.py:318-332` | `class EpisodicNode` | Episode 来源节点 |
| 3 | `graphiti_core/nodes.py:499-515` | `class EntityNode.generate_name_embedding` | 实体名向量 |
| 4 | `graphiti_core/nodes.py:907-916` | `class SagaNode` | 双时间语义注释 |
| 5 | `graphiti_core/edges.py:263-290` | `class EntityEdge` | 事实边 + 双时间字段 |
| 6 | `graphiti_core/graphiti.py:1334` | `Graphiti.add_episode` | 增量构建主流程 |
| 7 | `graphiti_core/graphiti.py:984-1044` | `_process_episode_data` | 来源追溯 + 批量落库 |
| 8 | `graphiti_core/utils/maintenance/edge_operations.py:715-745` | `_apply_temporal_invalidation` | 历史事实失效 |
| 9 | `graphiti_core/utils/maintenance/edge_operations.py:748-783` | `resolve_edge_contradictions` | 矛盾检测 |
| 10 | `graphiti_core/utils/maintenance/edge_operations.py:134` / `:786` | `extract_edges` / `_extract_edge_timestamps` | 关系抽取 / 时间抽取 |
| 11 | `graphiti_core/utils/maintenance/node_operations.py:816-891` | `resolve_extracted_nodes` | 实体消歧编排 |
| 12 | `graphiti_core/utils/maintenance/node_operations.py:456-484` | `_collect_candidate_nodes` | 候选收集 |
| 13 | `graphiti_core/utils/maintenance/dedup_helpers.py:321-380` | `_resolve_with_similarity` | 名称/MinHash 去重 |
| 14 | `graphiti_core/search/search.py:288-318` | `edge_search`（检索方法装配） | 混合搜索装配 |
| 15 | `graphiti_core/search/search_utils.py:1786-1801` | `rrf` | RRF 融合 |
| 16 | `graphiti_core/search/search_utils.py:185-235` | `edge_fulltext_search` | BM25/全文检索 |
| 17 | `graphiti_core/driver/neo4j/operations/search_ops.py:149-166` | `node_similarity_search`（Cypher 拼装） | 向量余弦检索 |
| 18 | `graphiti_core/graph_queries.py:28-128` | `get_range_indices` / `get_fulltext_indices` | 索引策略 |
| 19 | `graphiti_core/utils/bulk_utils.py:151-231` | `add_nodes_and_edges_bulk_tx` | 批量写 + embedding |

摘录（均逐字取自本次读取的 main 分支文件）：

**(1) `nodes.py:93-98`**
```python
class Node(BaseModel, ABC):
    uuid: str = Field(default_factory=lambda: str(uuid4()))
    name: str = Field(description='name of the node')
    group_id: str = Field(description='partition of the graph')
    labels: list[str] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=lambda: utc_now())
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/nodes.py:93-98` ｜ `class Node`

**(5) `edges.py:271-287`**
```python
    expired_at: datetime | None = Field(
        default=None, description='datetime of when the node was invalidated'
    )
    valid_at: datetime | None = Field(
        default=None,
        description=(
            'datetime of when the fact became true; future-tense plans/promises use the '
            'episode reference time rather than the future occurrence date'
        ),
    )
    invalid_at: datetime | None = Field(
        default=None,
        description='datetime of when the fact stopped being true; soft deadlines are not invalid_at',
    )
    reference_time: datetime | None = Field(
        default=None, description='reference timestamp from the episode that produced this edge'
    )
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/edges.py:271-287` ｜ `EntityEdge.valid_at` 等

**(8) `edge_operations.py:715-745`（失效核心）**
```python
def _apply_temporal_invalidation(
    resolved_edge: EntityEdge,
    invalidation_candidates: list[EntityEdge],
) -> list[EntityEdge]:
    """Expire the resolved edge and any candidate it contradicts. ..."""
    now = utc_now()
    # The edge arrived with an end date, so it is already historical.
    if resolved_edge.invalid_at and not resolved_edge.expired_at:
        resolved_edge.expired_at = now
    # A candidate that starts later supersedes this edge, so expire this one instead.
    if resolved_edge.expired_at is None:
        invalidation_candidates.sort(key=lambda c: (c.valid_at is None, ensure_utc(c.valid_at)))
        for candidate in invalidation_candidates:
            ...
            if (candidate_valid_at_utc is not None and resolved_edge_valid_at_utc is not None
                    and candidate_valid_at_utc > resolved_edge_valid_at_utc):
                resolved_edge.invalid_at = candidate.valid_at
                resolved_edge.expired_at = now
                break
    return resolve_edge_contradictions(resolved_edge, invalidation_candidates)
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/edge_operations.py:715-745` ｜ `_apply_temporal_invalidation`（摘录有省略，以原文为准）

**(9) `edge_operations.py:773-781`（旧边失效）**
```python
        # New edge invalidates edge
        elif (
            edge_valid_at_utc is not None
            and resolved_edge_valid_at_utc is not None
            and edge_valid_at_utc < resolved_edge_valid_at_utc
        ):
            edge.invalid_at = resolved_edge.valid_at
            edge.expired_at = edge.expired_at if edge.expired_at is not None else utc_now()
            invalidated_edges.append(edge)
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/edge_operations.py:773-781` ｜ `resolve_edge_contradictions`

**(11) `node_operations.py:825`（消歧策略自述）**
```python
    """Resolve nodes with semantic retrieval first, then deterministic and LLM dedup."""
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/node_operations.py:825` ｜ `resolve_extracted_nodes` docstring

**(13) `dedup_helpers.py:326-330` + `:356-367`（名称 + MinHash/LSH + Jaccard）**
```python
    """Attempt deterministic resolution using exact name hits and fuzzy MinHash comparisons.
    Exact normalized-name matching runs first for *all* names regardless of
    length or entropy.  The entropy gate only guards the fuzzy (MinHash/LSH)
    path where short or low-entropy names produce unreliable shingle sets.
    """
    ...
        # --- fuzzy matching via MinHash/LSH ---
        shingles = _cached_shingles(normalized_fuzzy)
        signature = _minhash_signature(shingles)
        candidate_ids: set[str] = set()
        for band_index, band in enumerate(_lsh_bands(signature)):
            candidate_ids.update(indexes.lsh_buckets.get((band_index, band), []))
        ...
            score = _jaccard_similarity(shingles, candidate_shingles)
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/maintenance/dedup_helpers.py:321-380` ｜ `_resolve_with_similarity`、`_minhash_signature`、`_lsh_bands`、`_jaccar...`（`_jaccard_similarity` @`dedup_helpers.py:132`）

**(14) `search.py:289-318`（BM25 + cosine + BFS 装配）**
```python
        # Build search tasks based on configured search methods
        search_tasks = []
        if EdgeSearchMethod.bm25 in config.search_methods:
            search_tasks.append(
                edge_fulltext_search(driver, query, search_filter, group_ids, 2 * limit)
            )
        if EdgeSearchMethod.cosine_similarity in config.search_methods:
            search_tasks.append(
                edge_similarity_search(driver, query_vector, ..., config.sim_min_score)
            )
        if EdgeSearchMethod.bfs in config.search_methods:
            search_tasks.append(
                edge_bfs_search(driver, bfs_origin_node_uuids, config.bfs_max_depth, ...)
            )
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/search/search.py:289-318` ｜ `edge_search`（摘录有省略，以原文为准）

**(15) `search_utils.py:1786-1801`（RRF）**
```python
def rrf(
    results: list[list[str]], rank_const=1, min_score: float = 0
) -> tuple[list[str], list[float]]:
    scores: dict[str, float] = defaultdict(float)
    for result in results:
        for i, uuid in enumerate(result):
            scores[uuid] += 1 / (i + rank_const)
    scored_uuids = [term for term in scores.items()]
    scored_uuids.sort(reverse=True, key=lambda term: term[1])
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/search/search_utils.py:1786-1795` ｜ `rrf`（注意：`rank_const` 默认 `1`，非经典 RRF 的 60）

**(16) `search_utils.py:203-206`（全文索引检索依赖数据库）**
```python
    match_query = """
    YIELD relationship AS rel, score
    MATCH (n:Entity)-[e:RELATES_TO {uuid: rel.uuid}]->(m:Entity)
    """
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/search/search_utils.py:197-206` ｜ `edge_fulltext_search` / `fulltext_query`

**(17) `driver/neo4j/operations/search_ops.py:149-165`（向量检索为全表余弦计算）**
```python
        cypher = (
            'MATCH (n:Entity)'
            + filter_query
            + """
            WITH n, """
            + get_vector_cosine_func_query(
                'n.name_embedding', '$search_vector', GraphProvider.NEO4J
            )
            + """ AS score
            WHERE score > $min_score
            RETURN
            """
```
其中 `graph_queries.py:151` `return f'vector.similarity.cosine({vec1}, {vec2})'`。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/driver/neo4j/operations/search_ops.py:149-166` ｜ `node_similarity_search`；`graphiti_core/graph_queries.py:143-151` ｜ `get_vector_cosine_func_query`

**(18) `graph_queries.py:40` + `:76-81` + `:120-127`（索引策略）**
```
CREATE INDEX FOR ()-[e:RELATES_TO]-() ON (e.uuid, e.group_id, e.name, e.created_at, e.expired_at, e.valid_at, e.invalid_at)
CREATE INDEX valid_at_episodic_index ... ON (n.valid_at)
CREATE INDEX expired_at_edge_index ... ON (e.expired_at)
CREATE INDEX valid_at_edge_index ... ON (e.valid_at)
CREATE INDEX invalid_at_edge_index ... ON (e.invalid_at)
CREATE FULLTEXT INDEX node_name_and_summary ... FOR (n:Entity) ON EACH [n.name, n.summary, n.group_id]
CREATE FULLTEXT INDEX edge_name_and_fact ... FOR ()-[e:RELATES_TO]-() ON EACH [e.name, e.fact, e.group_id]
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/graph_queries.py:28-128` ｜ `get_range_indices` / `get_fulltext_indices`

**(19) `bulk_utils.py:167-177` + `:192-208`（每节点/每边各一次 embedding）**
```python
    for node in entity_nodes:
        if node.name_embedding is None:
            await node.generate_name_embedding(embedder)
        entity_data: dict[str, Any] = {
            'uuid': node.uuid, 'name': node.name, 'group_id': node.group_id,
            'summary': node.summary, 'created_at': node.created_at,
            'name_embedding': node.name_embedding,
            'labels': list(set(node.labels + ['Entity'])),
        }
    ...
    for edge in entity_edges:
        if edge.fact_embedding is None:
            await edge.generate_embedding(embedder)
```
[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/bulk_utils.py:167-208` ｜ `add_nodes_and_edges_bulk_tx`

## ⑦ 依赖关系（pyproject.toml / 必须引入的第三方服务与数据库）[源码证据]

`pyproject.toml:1-17`（核心依赖，逐字）：
```toml
[project]
name = "graphiti-core"
version = "0.31.2"
requires-python = ">=3.10,<4"
dependencies = [
    "pydantic>=2.11.5",
    "neo4j>=5.26.0",
    "openai>=1.91.0",
    "tenacity>=9.0.0",
    "numpy>=1.0.0",
    "python-dotenv>=1.0.1",
    "posthog>=3.0.0",
    "certifi>=2026.10.19",
]
```
[源码证据] https://github.com/getzep/graphiti ｜ `pyproject.toml:1-17` ｜ `dependencies`

- **必须引入的第三方服务/数据库**：
  - **图数据库**：核心依赖硬编码 `neo4j>=5.26.0`（`pyproject.toml:12`）；README:165 列出 Neo4j 5.26 / FalkorDB 1.1.2 / Amazon Neptune(+OpenSearch) / Kuzu 0.11.2(deprecated)。`GraphProvider` 枚举（`driver/driver.py`）含 NEO4J/FALKORDB/KUZU/NEPTUNE 分支，源码中 `match driver.provider:` 遍布 `nodes.py`/`edges.py`。[源码证据] + [项目文档]
  - **LLM 推理服务**：`openai>=1.91.0` 为默认；README:167「OpenAI API key (Graphiti defaults to OpenAI for LLM inference and embedding)」，README:276 要求 `OPENAI_API_KEY`。可选 anthropic/groq/google-genai 等 extras（`pyproject.toml:20-30`）。[源码证据] + [项目文档]
  - **Embedding 服务**：`embedder/` 默认 OpenAI（`embedder/openai.py`），可选 azure/gemini/voyage。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/embedder/openai.py`
  - **遥测**：`posthog>=3.0.0`（`telemetry/telemetry.py`）。[源码证据] https://github.com/getzep/graphiti ｜ `pyproject.toml:15`、`graphiti_core/telemetry/telemetry.py`
  - **结构化输出要求**：README:169-172「works best with LLM services that support Structured Output ... Using other services may result in incorrect output schemas and ingestion failures」。[项目文档]
- 可选 extras：anthropic、groq、google-genai、kuzu(deprecated)、falkordb、falkordblite、voyageai、gliner2、neo4j-opensearch、sentence-transformers、neptune、tracing、dev。[源码证据] https://github.com/getzep/graphiti ｜ `pyproject.toml:19-50`
- **结论**：Graphiti 不是「纯 Python 库」，必须自带一套图数据库 + 一个支持 Structured Output 的 LLM + 一个 embedding 服务；这与 JarvisAI「不引入 Neo4j 等额外数据库」约束直接冲突。[架构建议]

## ⑧ 部署与运行要求 [项目文档] + [源码证据]

- Python `>=3.10,<4`（`pyproject.toml:7`）；README:164「Python 3.10 or higher」。[源码证据] + [项目文档]
- 图数据库：Neo4j 5.26 / FalkorDB 1.1.2 / Amazon Neptune Database Cluster 或 Neptune Analytics Graph + Amazon OpenSearch Serverless（全文检索后端）/ Kuzu 0.11.2（**deprecated**）。[项目文档] https://github.com/getzep/graphiti ｜ `README.md:162-166`
- `OPENAI_API_KEY` 必设（README:276-277）；也支持 OpenAI-compatible 端点（DeepSeek/Together/OpenRouter/Ollama/vLLM/llama.cpp/LM Studio，README:278-281）。[项目文档]
- 初始化：`Graphiti(...)` 后调 `build_indices_and_constraints()`（`graphiti.py:805-837` 委托 `driver.build_indices_and_constraints`，`neo4j_driver.py:215-223` 用 `get_range_indices + get_fulltext_indices`）。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/graphiti.py:805-837`、`graphiti_core/driver/neo4j_driver.py:215-223`
- 运行形态：可作为库嵌入、`server/graph_service`（FastAPI）、`mcp_server`（MCP）、Docker Compose（`docker-compose.yml`，README:296-314）。[项目文档] + [源码证据]
- **摄入必须串行**：`graphiti.py:1410-1413`「It's important that each episode is added sequentially and awaited before adding the next one」。原因是新边失效逻辑依赖已有图的当前状态，乱序会破坏 `valid_at/invalid_at`。[源码证据] + [架构建议]
- 并发旋钮：`SEMAPHORE_LIMIT` 环境变量，默认 10，用于避免 LLM 429（README:261-271）。[项目文档]

## ⑨ 性能与资源消耗 [源码证据] + [项目文档] + [未验证]

- **Embedding 调用次数**：每个新建/无 embedding 的 `EntityNode` 调 1 次 `generate_name_embedding`（`bulk_utils.py:168-169`、`nodes.py:506-515`），每条 `EntityEdge` 调 1 次 `generate_embedding`（`bulk_utils.py:193-194`、`edges.py:292-303`）；`create_entity_node_embeddings`（`nodes.py:1157-1166`）与 `create_entity_edge_embeddings`（`edges.py:1045-1051`）为 `create_batch` 批量版本。[源码证据]
- **LLM 调用点（每个 episode，非精确计数）**：`extract_nodes`（`node_operations.py:73`）、`extract_edges`（`edge_operations.py:134`）、`_extract_edge_timestamps`（`edge_operations.py:786`，「lightweight LLM call」）、`_resolve_with_llm`（消歧，`node_operations.py:882`）、`dedupe_edges`/`summarize_nodes`/`extract_attributes`（`prompts/` 与 `node_operations.py:985`）、community/saga 摘要。**精确每 episode LLM 调用次数与 token 成本：源码未给出统计 → [未验证]**。[源码证据] + [未验证]
- **并发**：`semaphore_gather(..., max_coroutines=...)`（`bulk_utils.py:112-119,313-328,346-377,403-415,516-518,562-575`），由 `SEMAPHORE_LIMIT`（默认 10）控制。[源码证据] + [项目文档]
- **批量写入**：`add_nodes_and_edges_bulk_tx`（`bulk_utils.py:151-231`）把 episodes/nodes/edges 组装成列表，经 `graph_operations_interface.*_save_bulk(...)` 一次性写；Neo4j 侧为 `UNWIND` 批量 Cypher（`node_db_queries.py` / `edge_db_queries.py` 的 `get_*_save_bulk_query`）；Kuzu 因 `UNWIND` 不支持 `STRUCT[]` 退化为逐条插入（`bulk_utils.py:233-240` 含 FIXME）。[源码证据]
- **批内去重复杂度**：`bulk_utils.py:431-435` 源码注释自述「this loop is O(n^2) in the number of nodes inside the batch because we rebuild the MinHash index ... if batches grow significantly we should switch to an incremental index or chunked processing」。[源码证据] https://github.com/getzep/graphiti ｜ `graphiti_core/utils/bulk_utils.py:431-435`
- **向量检索复杂度（重要）**：`node_similarity_search`（`driver/neo4j/operations/search_ops.py:149-166`）用 `MATCH (n:Entity)` 全表扫描 + `vector.similarity.cosine(n.name_embedding, $search_vector)` 逐行算分再 `ORDER BY score DESC LIMIT`，**没有 ANN 向量索引**（`get_fulltext_indices` 只建全文/范围索引，未见 `CREATE VECTOR INDEX`）。即向量检索为 O(N) 全表余弦，N 为 group 内实体数。[源码证据] + [架构建议]
- **索引策略**：范围索引覆盖 `uuid/group_id/name/created_at/valid_at/invalid_at/expired_at`（`graph_queries.py:28-81`），4 个 Neo4j FULLTEXT INDEX（`episode_content`/`node_name_and_summary`/`community_name`/`edge_name_and_fact`，`graph_queries.py:119-128`）。[源码证据]
- **RRF 参数**：`rrf(results, rank_const=1, min_score=0)`（`search_utils.py:1786-1787`），`1/(i+rank_const)`；另支持 cross-encoder reranker、node_distance_reranker、episode/mentions 等 rerank（`search.py:378-451`、`search_utils.py:1804`）。[源码证据]
- **无具体基准数据**：QPS、延迟、内存、单 episode 平均耗时数值 → 源码/README 未给出 → [未验证]。

## ⑩ 项目限制与已知问题 [项目文档] + [源码证据]

- **是框架不是服务**：README:81-82「You supply the graph database, LLM, and embedder, and you build the service around it: ingestion, tenancy, access control, and operations」；README:89-90「Neither is an agent memory product」。即多租户、鉴权、运维、摄入调度均需自建。[项目文档]
- **强绑定外部图数据库**：必须部署 Neo4j/FalkorDB/Neptune，且查询大量是 Cypher 原生（`nodes.py`/`edges.py`/`search_utils.py` 内嵌 Cypher），迁移到非图数据库代价高。[源码证据] + [架构建议]
- **LLM 结构化输出依赖**：README:169-172 明确小模型/不支持 Structured Output 的服务会导致 schema 错误与摄入失败。[项目文档]
- **429 限流**：README:261-271 默认低并发规避 LLM 429；摄入吞吐受 LLM 供应商配额制约。[项目文档]
- **摄入必须串行**：`graphiti.py:1410-1413`；并发多 episode 写入有正确性风险。[源码证据]
- **Kuzu 已废弃**：README:216、README:428「Kuzu is deprecated (upstream project unmaintained) and will be removed in a future release」；`pyproject.toml:kuzu` extra 注释亦标注 Deprecated。[项目文档] + [源码证据]
- **向量检索无 ANN 索引**：见 ⑨，规模化后 O(N) 全表余弦是瓶颈。[源码证据] + [架构建议]
- **批内去重 O(n^2)**：见 ⑨ 源码注释。[源码证据]
- **posthog 遥测**：`pyproject.toml:15` 核心依赖含 `posthog>=3.0.0`，实现位于 `graphiti_core/telemetry/telemetry.py`（主 Agent 给出 `:19` 为 PostHog 初始化处；本 Agent 已核实依赖声明、未逐行读该实现文件 → 具体行号 [未验证]）。自托管/离线场景需注意外联；JKG 借鉴算法时不要带入该遥测。[源码证据] + [实测结果]（主 Agent 转述）+ [风险]
- **已知 issue 规模**：API `open_issues_count=558`（含 PR 与 issue 混计），未逐条核实 → [实测结果] + [未验证]。

## ⑪ 二次开发难度 [架构建议] + [源码证据]

- **有利因素**：分层清晰——`GraphDriver`/`GraphProvider`（`driver/driver.py`）、`GraphOperationsInterface`（`driver/graph_operations/graph_operations.py`，`nodes.py:112-116` 等处先尝试接口再退回 `match provider`）、`SearchInterface`（`driver/search_interface/search_interface.py`）、`LLMClient`/`EmbedderClient`/`CrossEncoderClient` 均为可替换抽象；`entity_types`/`edge_types` 支持 Pydantic 自定义本体（`graphiti.py:1344-1348`）；`group_id` 天然支持分区。[源码证据]
- **不利因素**：算法层与 Cypher 强耦合（`search_utils.py`、`nodes.py`、`edges.py` 内嵌大量后端分支）；双时间失效逻辑（`edge_operations.py`）依赖图数据库对边属性的原子更新；把 `MENTIONS`/`RELATES_TO`/`HAS_EPISODE`/`NEXT_EPISODE` 图结构映射到关系表需重写查询层。[架构建议]
- **综合评估**：替换 LLM/Embedder 供应商 = 低难度；新增一个图数据库后端 = 中高难度（需实现全套 `driver/*/operations/*_ops.py`）；迁移到 SQLite 关系模型 = 高难度（等价于重写查询与失效层）。[架构建议]

## ⑫ 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

- **结论：建议「复用算法与设计思想」，不建议整体引入/替换 JME，不建议引入 Neo4j。**
- 可借鉴（高价值）：双时间字段模型（`valid_at/invalid_at/expired_at/created_at`）、`EpisodicNode`+`episodes` 来源追溯、三级实体消歧（embedding 候选 → 精确/MinHash → LLM）、矛盾/失效算法 `resolve_edge_contradictions`、RRF 融合、增量 episode 编排。
- 不复用：Neo4j/Cypher 全栈、独立图数据库、把图谱作为主存储、绕过 JME 直接改原始记忆（违反给定约束）。
- 首选参考项目：**Graphiti**（相对 Cognee，其时序语义、来源追溯、失效算法在源码中更集中、字段定义更清晰，且 Apache-2.0 商用友好）。[架构建议]

---

## Graphiti 重点定位专项（逐项给源码证据）

| 需求项 | 结论 | 证据 |
|---|---|---|
| **双时间语义** | 事实有效区间 = `EntityEdge.valid_at`~`invalid_at`；系统记录时间 = `Edge.created_at` + `EntityEdge.expired_at`；`SagaNode` 注释明确区分 episode-time 与 ingestion-time；`EpisodicNode(created_at=now, valid_at=reference_time)` | [源码证据] `edges.py:263-290`、`edges.py:49-54`、`nodes.py:907-916`、`graphiti.py:1448-1460` |
| **Entity / Edge / Episode 三类节点字段** | `EntityNode`(name_embedding/summary/attributes)、`EntityEdge`(name/fact/fact_embedding/episodes/valid_at/invalid_at/expired_at/reference_time)、`EpisodicNode`(source/source_description/content/valid_at/entity_edges) | [源码证据] `nodes.py:318-332`、`nodes.py:499-504`、`edges.py:263-290` |
| **实体消歧与去重** | 三级：`_collect_candidate_nodes`（identity 属性 + 精确名 + 语义向量候选，`NODE_DEDUP_COSINE_MIN_SCORE=0.6` @`node_operations.py:68`）→ `_resolve_with_identity_properties` → `_resolve_with_similarity`（精确名 + MinHash/LSH + Jaccard，熵门控）→ `_resolve_with_llm`（LLM 判定）；`resolve_extracted_nodes` docstring「semantic retrieval first, then deterministic and LLM dedup」 | [源码证据] `node_operations.py:68,456-484,589-623,816-891`、`dedup_helpers.py:321-380,132` |
| **关系抽取** | `extract_edges`（`edge_operations.py:134`）用 `prompts/extract_edges.py` + LLM 结构化输出产出 `EntityEdge`；时间字段由 `_extract_edge_timestamps`（`edge_operations.py:786`）轻量 LLM 调用补齐；批量版 `combined_extraction.py:58` `extract_nodes_and_edges` | [源码证据] `edge_operations.py:134,786`、`graphiti.py:945`、`utils/maintenance/combined_extraction.py:58` |
| **历史事实失效 / 新事实更新** | `_apply_temporal_invalidation`（`edge_operations.py:715-745`）+ `resolve_edge_contradictions`（`edge_operations.py:748-783`）：新边 `valid_at` 晚于旧边 → 旧边 `invalid_at=新边.valid_at`、`expired_at=now`；**失效边不删除**，随 `entity_edges = resolved_edges + invalidated_edges`（`graphiti.py:1507`）写回图 | [源码证据] `edge_operations.py:715-783`、`graphiti.py:1507` |
| **Episode 来源追溯** | `EpisodicNode.entity_edges` 存引用的事实边 uuid；`EntityEdge.episodes` 存引用它的 episode uuid；`EpisodicEdge`（`MENTIONS`，`edges.py:143`）由 `build_episodic_edges`（`graphiti.py:1031`）生成；`EpisodicNode.get_by_entity_node_uuid`（`nodes.py:469-496`，`MATCH (e:Episodic)-[r:MENTIONS]->(n:Entity ...)`）；`graphiti.py:2197` 亦用 `MATCH (e:Episodic)-[:MENTIONS]->(n:Entity ...)` 统计；README:76「Every derived fact traces back here」 | [源码证据] `nodes.py:325-327,469-496`、`edges.py:143,267-270`、`graphiti.py:1031-1033,2197`；[项目文档] `README.md:76` |
| **增量图谱构建流程** | `add_episode` 单条增量：`retrieve_episodes`（历史上下文）→ 抽取 → 与现有图消歧（`resolve_extracted_nodes`/`resolve_extracted_edges`）→ 失效旧边 → `add_nodes_and_edges_bulk` 落库；批量 `add_episode_bulk`（`graphiti.py:1588`）+ `bulk_utils.dedupe_nodes_bulk/dedupe_edges_bulk`（两遍策略） | [源码证据] `graphiti.py:1334-1586,1588`、`utils/bulk_utils.py:388-400` |
| **混合搜索** | `search.py:289-318` 装配 BM25(`edge_fulltext_search`)、cosine(`edge_similarity_search`)、BFS(`edge_bfs_search`)；`rrf`（`search_utils.py:1786-1801`）融合，另有 cross-encoder / node_distance / episode_mentions reranker；`search_config_recipes.py:36-63` 预置 `COMBINED_HYBRID_SEARCH_*` 配方；全文与向量均依赖数据库能力（Neo4j FULLTEXT INDEX + `vector.similarity.cosine` 全表计算） | [源码证据] `search/search.py:289-318,378-451`、`search/search_utils.py:185-235,1786-1801,1804`、`search/search_config_recipes.py:36-63`、`graph_queries.py:119-128`、`driver/neo4j/operations/search_ops.py:149-166` |

---

# 第二部分：Cognee（topoteretes/cognee）

> **取证通道说明（重要）**：cognee 仓库较大（codeload tarball 72 MB、解压 5175 文件），主通道用 jsDelivr CDN（`https://cdn.jsdelivr.net/gh/topoteretes/cognee@main/<path>`）逐文件读取；文件树由 `data.jsdelivr.com/v1/package/gh/topoteretes/cognee@main` 取得（1687 文件、1182 个 `.py`）。**版本一致性三重校验**：① 23 个被引用文件用 `@main` 与 HEAD commit SHA `8853378eae...` 各取一份做 MD5 比对，21 个一致，`LICENSE` 与 `get_graph_engine.py` 两次 `@SHA` 请求被 CDN「Package size exceeded 50 MB」拒绝（返回错误文本，非真实差异），`cognify.py` 单独二次确认 `@main` 与 `@SHA` MD5 相同（`4ae65206d2ecb3e3d129832d9750fdfa`）；② 研究后期 codeload tarball 后台下载最终完成并解压（`/tmp/kg-a/topoteretes_cognee/`），把同样 23 个文件与 jsDelivr 版本做 MD5 比对，**23/23 全部一致（0 diff、0 missing）**，彻底确认 jsDelivr 版本 = codeload `main` = HEAD SHA；③ 故本文所有行号均以该版本为准。[实测结果]
> 另注：`data.jsdelivr.com` 文件树为缓存快照，其中 `cognee/tasks/temporal_awareness/graphiti_model.py` 在 HEAD SHA 上实测 404（不存在），故该文件**未作为证据**。[实测结果]
> 所有行号均来自本次实际读取的 `@main`（= HEAD SHA）文件内容。

## ① 官方仓库信息与默认分支/最新稳定版本 [实测结果] + [源码证据]

- 仓库 URL：https://github.com/topoteretes/cognee
- 默认分支：`main`（API `default_branch`）
- 最新 release：`v1.6.7`，发布于 2026-11-06T17:15:07Z
- 最近 tags：`v1.6.7, v1.6.6, v1.6.6rc1, v1.6.5, v1.6.5.dev0, v1.6.4, v1.6.4.dev0, v1.6.3`
- `pyproject.toml:2-5` `name = "cognee"`、`version = "1.6.7"`、`description = "Cognee - is a library for enriching LLM context with a semantic layer for better understanding and reasoning."` [源码证据] https://github.com/topoteretes/cognee ｜ `pyproject.toml:2-5` ｜ `name`/`version`
- 核实所用 HEAD SHA：`8853378eae5366addb064e758e560a456146ae1a`（2026-11-06T20:00:54Z，「chore(mcp): Release cognee-mcp 0.5.8 (SDK-1449) (#6605)」）
- `pushed_at` 2026-11-12T08:45:34Z，`created_at` 2023-08-16T16:16:33Z，stars 33263，open_issues 1123
- 定位（API description）：「Cognee is the open-source AI memory platform for agents. Give your AI agents persistent long-term memory」；论文见 README:297「Optimizing the Interface Between Knowledge Graphs and LLMs for Complex Reasoning」(arxiv 2505.24478) [项目文档]
- 规模：文件树实测 1687 个文件、1182 个 `.py`（含 tests/evals/examples），为大型 monorepo。[实测结果]

## ② LICENSE 类型（读 LICENSE 原文关键条款）[源码证据] + [风险]

- API `license.spdx_id = "Apache-2.0"`、`license.name = "Apache License 2.0"`；`pyproject.toml:12` `license = "Apache-2.0"`、`pyproject.toml:16` classifier「License :: OSI Approved :: Apache Software License」。[实测结果] + [源码证据] https://github.com/topoteretes/cognee ｜ `pyproject.toml:12,16`
- 根 `LICENSE` 为 Apache License Version 2.0 全文（201 行），关键条款行号与 Graphiti 的 Apache-2.0 文本一致：
  - `LICENSE:66-71` 第 2 节 `Grant of Copyright License`（perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable，含 Derivative Works）
  - `LICENSE:73-87` 第 3 节 `Grant of Patent License`（含专利诉讼终止条款）
  - `LICENSE:89-104` 第 4 节 `Redistribution`（(a) 附 LICENSE 副本、(b) 修改文件加显著声明、(c) 保留版权/专利/商标/署名）
  - `LICENSE:106-141` 第 4(d) 节 NOTICE 处理
  - `LICENSE:143-145` 第 7 节 `Disclaimer of Warranty`（"AS IS" BASIS）、`LICENSE:153-162` 第 8 节 `Limitation of Liability`、`LICENSE:198` 附录
  [源码证据] https://github.com/topoteretes/cognee ｜ `LICENSE:66-162` ｜ 上述各节
- `NOTICE.md:1-4`：
```
topoteretes - cognee
Copyright © 2024 Topoteretes UG. (haftungsbeschränkt), Schonehauser Allee 163, Berlin.
This project includes software developed at Topoteretes UG. (https://www.cognee.ai/).
```
[源码证据] https://github.com/topoteretes/cognee ｜ `NOTICE.md:1-4` ｜ 版权主体
- 结论：核心代码 Apache-2.0，允许商用/修改/再分发；义务含保留 LICENSE 与 NOTICE、修改声明、保留署名。[源码证据] + [架构建议]
- **[风险] 开源核心之外存在商业授权边界**：README:282 明确「Using Postgres as a graph store is currently released as a demo feature. The production-ready version is available as a **licensed product**」；`modules/cognify/config.py:119-124` `GLINER_DEMO_NOTICE` 亦写明「The production-grade GLiNER extraction ... is available with a cognee enterprise licence」；README:137 同样标注 GLiNER 为 demo。[项目文档] + [源码证据] https://github.com/topoteretes/cognee ｜ `README.md:137,282`、`cognee/modules/cognify/config.py:119-124`
- 仓库另有 `DCO.md`、`licenses/` 目录；本次未逐文件核对第三方依赖许可证 → [未验证]。

## ③ 项目目录结构 [源码证据]（基于 jsDelivr 文件树 + 实际读取）

顶层（文件树实测）：`cognee/`（核心库）、`cognee-mcp/`、`cognee-starter-kit/`、`cognee-frontend/`、`distributed/`、`deployment/`、`evals/`、`examples/`、`notebooks/`、`assets/`、`tools/`、`bin/`、`licenses/`、`logs/`、`pyproject.toml`、`poetry.lock`、`uv.lock`、`Dockerfile`、`Dockerfile.ci`、`docker-compose.yml`、`entrypoint.sh`、`README.md`、`README_ko.md`、`LICENSE`、`NOTICE.md`、`DCO.md`、`CONTRIBUTING.md`、`AGENTS.md`、`CLAUDE.md`、`SECURITY.md`、`mise.toml`、`mypy.ini`。[源码证据] https://github.com/topoteretes/cognee ｜ 仓库根目录（jsDelivr 文件树）

`cognee/` 关键子模块：
- `cognee/api/v1/`：`cognify/`、`search/`、`add/`、`memify/` 等 HTTP/SDK 入口（`cognify/cognify.py` 为 ECL 入口）[源码证据] 同上 ｜ `cognee/api/v1/cognify/cognify.py`
- `cognee/modules/pipelines/`（43 个 `.py`）：`operations/pipeline.py`、`run_tasks.py`、`run_tasks_base.py`、`run_tasks_data_item.py`、`run_tasks_distributed.py`、`tasks/task.py`、`models/{Task,Pipeline,PipelineRun,TaskRun}.py`、`layers/`、`operations/run_parallel.py` [源码证据] 同上 ｜ `cognee/modules/pipelines/`
- `cognee/modules/cognify/`：`config.py`、`memory_pipelines.py`（两阶段驱动）、`rollback.py` [源码证据] 同上 ｜ `cognee/modules/cognify/memory_pipelines.py`
- `cognee/tasks/`（94 个 `.py`）：`documents/`、`graph/`（`extract_graph_from_data.py`、`cascade_extract/`、`gliner_demo/`、`models.py`）、`storage/`（`add_data_points.py`、`index_data_points.py`、`index_graph_edges.py`）、`summarization/`、`chunks/`、`ingestion/`、`temporal_awareness/`、`temporal_graph/`、`memify/`、`provenance/` [源码证据] 同上 ｜ `cognee/tasks/`
- `cognee/infrastructure/databases/`：`graph/`（`config.py`、`get_graph_engine.py`、`graph_db_interface.py`、`supported_databases.py`、`kuzu/`、`neo4j_driver/`、`neptune_driver/`、`ladybug/` 等）、`vector/`（`config.py`、`lancedb/`、`pgvector/`、`chromadb/`、`embeddings/`）、`relational/`（`config.py`、`sqlalchemy/`）、`cache/`、`hybrid/`、`unified/`、`dataset_database_handler/`、`provenance/` [源码证据] 同上 ｜ `cognee/infrastructure/databases/`
- `cognee/modules/graph/`：`models/{Node,Edge,EdgeType}.py`（SQLAlchemy 表）、`cognee_graph/{CogneeGraph,CogneeGraphElements,CogneeAbstractGraph}.py`、`utils/`（`deduplicate_nodes_and_edges.py`、`get_graph_from_model.py`、`retrieve_existing_edges.py`、`find_existing_edge_identities`）、`methods/upsert_nodes.py`/`upsert_edges.py` [源码证据] 同上 ｜ `cognee/modules/graph/`
- `cognee/modules/data/processing/`（`Document.py`、`TextDocument.py`、`PdfDocument.py`、`has_new_chunks.py`）、`cognee/modules/chunking/`、`cognee/modules/ontology/`、`cognee/modules/users/`、`cognee/modules/engine/`、`cognee/modules/search/` [源码证据] 同上
- `cognee/shared/data_models.py`（`KnowledgeGraph` Pydantic 本体）、`cognee/shared/pipeline_names.py`、`cognee/alembic/versions/`（含 `1daae0df1866_incremental_loading.py`）、`cognee/infrastructure/llm/extraction/knowledge_graph/extract_content_graph.py` [源码证据] 同上
- 注：`cognee/infrastructure/databases/graph/supported_databases.py` 与 `vector/supported_databases.py` 内容均为单行 `supported_databases = {}`（真实源码，适配层改为工厂内硬编码分支）。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/infrastructure/databases/graph/supported_databases.py:1`、`vector/supported_databases.py:1`

## ④ 核心数据模型 [源码证据]

**(a) 知识图谱本体（LLM 抽取目标）**：`cognee/shared/data_models.py:40-77`
```python
data_models.py:49  class Node(BaseModel):
data_models.py:52      id: str
data_models.py:53      name: str = ""
data_models.py:54      type: str
data_models.py:55      description: str
data_models.py:62  class Edge(BaseModel):
data_models.py:65      source_node_id: str
data_models.py:66      target_node_id: str
data_models.py:67      relationship_name: str
data_models.py:68      description: str | None = Field(None,
data_models.py:70          description="Concrete one-sentence fact expressed by this edge, using endpoint names.")
data_models.py:73  class KnowledgeGraph(BaseModel):
data_models.py:76      nodes: list[Node] = Field(..., default_factory=list)
data_models.py:77      edges: list[Edge] = Field(..., default_factory=list)
```
（另有 `llm_provider == "gemini"` 的条件分支 `data_models.py:12-46`，为 Gemini 兼容性给 Node/Edge 加了 `label` 字段。）[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/shared/data_models.py:12-77` ｜ `Node`/`Edge`/`KnowledgeGraph`

**(b) 关系库（SQLAlchemy）节点/边表**：`cognee/modules/graph/models/Node.py:19-49`、`Edge.py:18-44`
```python
Node.py:19  class Node(Base):
Node.py:20      __tablename__ = "nodes"
Node.py:22      id: Mapped[UUID] ... primary_key=True
Node.py:26      user_id: Mapped[UUID]
Node.py:28      data_id: Mapped[UUID]
Node.py:30      dataset_id: Mapped[UUID] ... index=True
Node.py:31      pipeline_run_id: Mapped[UUID | None] ... index=True
Node.py:35      label / type: Mapped[str]
Node.py:37      indexed_fields: Mapped[list] = mapped_column(JSON)
Node.py:39      attributes: Mapped[dict | None] = mapped_column(JSON)
Node.py:41      created_at: Mapped[datetime] ... default=datetime.now(timezone.utc)
Node.py:45      __table_args__ = (Index("index_node_dataset_slug", "dataset_id", "slug"), ...)
```
`Edge.py` 另有 `source_node_id`、`destination_node_id`、`relationship_name`（`Edge.py:34-37`）。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/graph/models/Node.py:19-49`、`cognee/modules/graph/models/Edge.py:18-44` ｜ `Node`/`Edge` 表

**(c) 双时间语义——与 Graphiti 的关键差异 [源码证据]**：cognee 上述 `Node`/`Edge`/`KnowledgeGraph` 模型**只有 `created_at`，没有 `valid_at` / `invalid_at` / `expired_at` 事实有效区间字段**，也没有 Episode 节点类型。其时序能力另有实现：`cognee/api/v1/cognify/cognify.py:61-70` `TEMPORAL_COGNIFY_DEPRECATED` 明确「cognee 1.6.2 was the last release in which `temporal_cognify=True` built the event graph; since 1.6.3 the flag has no effect. **cognify() now extracts dates as Timestamp nodes by default, and `SearchType.TEMPORAL` reranks by them**」，并说明旧 Event nodes 不再被索引。即 cognee 当前是「Timestamp 节点 + 搜索重排」，而非 Graphiti 式「事实边上的双时间区间 + 自动失效」。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/api/v1/cognify/cognify.py:61-70`、`cognee/shared/data_models.py:40-77`、`cognee/modules/graph/models/Edge.py:42-44`
- 补充：文件树缓存快照里有 `cognee/tasks/temporal_awareness/graphiti_model.py`，但 HEAD SHA 实测 404 不存在，故「cognee 内置集成 Graphiti」这一说法本次**无法取证 → [未验证]**。[实测结果]

**(d) 来源追溯（provenance）不是节点字段，而是独立机制**：`CognifyConfig.provenance_tracking`（`modules/cognify/config.py:30-32`）默认 `False`（「Opt-in audit-grade provenance ledger ... Default OFF」）；开启时任务列表追加 `Task(record_provenance, needs_llm=False)`（`cognify.py:735-738`）；图库接口提供 `attach_node_source_refs` / `attach_edge_source_refs` / `find_nodes_by_source_ref` / `find_edges_by_source_ref` / `find_*_source_refs_by_pipeline_run`（`infrastructure/databases/graph/graph_db_interface.py:280-515`）；`add_data_points.py:233-239` 用 `make_source_ref_key(dataset.id, data_id)` + `collect_chunk_ownership` 把 ref 折叠进图写入。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/cognify/config.py:30-32`、`cognee/api/v1/cognify/cognify.py:735-738`、`cognee/infrastructure/databases/graph/graph_db_interface.py:280-515`、`cognee/tasks/storage/add_data_points.py:233-239`

## ⑤ 核心执行流程（入口到落库的调用链）[源码证据]

`cognify()`（`cognee/api/v1/cognify/cognify.py:137`）按 dataset 跑**两阶段 pipeline**（`cognee/modules/cognify/memory_pipelines.py:1-38` docstring 原文）：
```
1. ``indexing_pipeline``: classify, chunk, store and embed the chunks. No LLM call.
   When it completes the chunk searches answer (CHUNKS, CHUNKS_LEXICAL, RAG_COMPLETION, HYBRID_COMPLETION).
2. ``cognify_pipeline``: extract entities and relationships, summarize, write the graph.
   It cuts the same chunks the indexing run stored, finds them in the vector store
   (find_indexed_chunks) and does not embed them twice.
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/cognify/memory_pipelines.py:1-38` ｜ `run_memory_pipelines` 模块 docstring

调用链（逐行）：
1. `cognify.py:500-538` 解析 extractor（`gliner_demo` / 默认），调 `get_default_tasks(...)` 或 `get_gliner_demo_tasks(...)` 得到 `tasks: list[Task]`
2. `cognify.py:541` `get_pipeline_executor(run_in_background=...)`
3. `cognify.py:548-565` `use_indexing` 时按路由构造 `get_indexing_tasks()` 任务列表
4. `cognify.py:579-597` 按 `CognifyRoute`（STANDARD / DLT_SOURCE / CODE / CODE_REPO）分派任务列表，`pipeline_needs_llm(...)` 汇总
5. `cognify.py:604-619` `pipeline_executor_func(pipeline=run_memory_pipelines, indexing_tasks=..., tasks=..., pipeline_name=COGNIFY_PIPELINE_NAME, incremental_loading=..., graph_db_config=..., vector_db_config=..., llm_config=..., embedding_config=..., rollback_handler=...)`
6. `run_memory_pipelines` → `run_pipeline`（`modules/pipelines/operations/pipeline.py:58-148`）→ `setup_and_check_environment`（:102）→ `resolve_authorized_user_datasets`（:109）→ 逐 dataset `run_pipeline_per_dataset`（:151）→ `run_tasks`（:180，即 `modules/pipelines/operations/run_tasks.py:66`）
7. 每 item 依次执行 Task 列表（ECL 三段，见下）
8. LOAD 落库：`tasks/storage/add_data_points.py:74` → `get_graph_from_model`（:130）→ `deduplicate_nodes_and_edges`（:144）→ `get_unified_engine()`（:160，图+向量统一引擎）→ `upsert_nodes`/`upsert_edges`（:191-219，关系表单事务）→ `graph_engine.add_nodes`/`add_edges`（:274-309，带 `source_ref_key`）→ `index_data_points`/`index_graph_edges`（import :31-32）
9. 检索入口 `cognee/api/v1/search/search.py:42` `search(query_text, query_type=SearchType.HYBRID_COMPLETION, ...)`
[源码证据] https://github.com/topoteretes/cognee ｜ 上述各文件:行号（见 ⑥ 表）

## ⑥ 关键实现文件（文件路径:行号 + 标识符 + 真实摘录）[源码证据]

| # | 文件路径:行号 | 标识符 | 作用 |
|---|---|---|---|
| 1 | `cognee/api/v1/cognify/cognify.py:137` | `cognify` | SDK/API 入口 |
| 2 | `cognee/api/v1/cognify/cognify.py:677-740` | `get_default_tasks` | **ECL 三段任务序列** |
| 3 | `cognee/api/v1/cognify/cognify.py:743-767` | `get_indexing_tasks` | indexing_pipeline 任务 |
| 4 | `cognee/api/v1/cognify/cognify.py:579-619` | `tasks_by_route` / `pipeline_executor_func` | 路由 + 执行器 |
| 5 | `cognee/modules/cognify/memory_pipelines.py:1-38` | 模块 docstring | 两阶段 pipeline 定义 |
| 6 | `cognee/modules/pipelines/operations/pipeline.py:58-148` | `run_pipeline` | pipeline 抽象 |
| 7 | `cognee/modules/pipelines/operations/run_tasks.py:66-95` | `run_tasks` | 单次 run 编排 |
| 8 | `cognee/modules/pipelines/tasks/task.py:35-104` | `TaskSpec` / `BoundTask` | Task 抽象 |
| 9 | `cognee/tasks/graph/extract_graph_from_data.py:234-298` | `extract_graph_from_data` | 知识提取（LLM） |
| 10 | `cognee/tasks/graph/extract_graph_from_data.py:44-62` | `_remove_duplicate_extracted_nodes_by_id` | 抽取去重 |
| 11 | `cognee/tasks/storage/add_data_points.py:74-219` | `add_data_points` | LOAD 落库 |
| 12 | `cognee/modules/graph/utils/deduplicate_nodes_and_edges.py:4-20` | `deduplicate_nodes_and_edges` | 节点/边去重 |
| 13 | `cognee/modules/data/processing/has_new_chunks.py:5-34` | `has_new_chunks` | 增量判定 |
| 14 | `cognee/alembic/versions/1daae0df1866_incremental_loading.py:29-48` | `upgrade` | `data.pipeline_status` 迁移 |
| 15 | `cognee/infrastructure/databases/graph/config.py:47` | `GraphConfig.graph_database_provider` | **默认图库 = ladybug** |
| 16 | `cognee/infrastructure/databases/graph/get_graph_engine.py:231-572` | `create_graph_engine` / `_create_graph_engine` | 图库适配工厂 |
| 17 | `cognee/infrastructure/databases/graph/graph_db_interface.py:95-892` | `GraphDBInterface(ABC)` | 图库抽象接口 |
| 18 | `cognee/infrastructure/databases/vector/config.py:32` | `VectorConfig.vector_db_provider` | 默认向量库 = lancedb |
| 19 | `cognee/infrastructure/databases/relational/config.py:22` | `RelationalConfig.db_provider` | 默认关系库 = sqlite |
| 20 | `cognee/shared/data_models.py:40-77` | `KnowledgeGraph` / `Node` / `Edge` | 图谱本体 |
| 21 | `cognee/modules/graph/models/Node.py:19-49` | `Node`（SQLAlchemy） | 关系表模型 |
| 22 | `cognee/api/v1/search/search.py:42-137` | `search` / `SearchType` | 检索入口与类型 |
| 23 | `pyproject.toml:22-140` | `dependencies` | 依赖清单 |

摘录（逐字取自实读文件）：

**(2) `cognify.py:697-733`（ECL 三段，本次研究最关键的证据）**
```python
    # EXTRACT: classify raw Data items into typed Document objects, then split
    # them into semantic text chunks. needs_llm=False marks the tasks that
    # never call the LLM; ...
    tasks = list(build_chunking_tasks(chunker, await resolve_chunk_size(chunk_size)))
    ...
    tasks += [
        # COGNIFY: extract entities and relationships into a knowledge graph and
        # summarize each chunk for retrieval with the LLM.
        Task(
            extract_graph_and_summarize,
            graph_model=graph_model,
            ...
        ),
        # LOAD: persist nodes, edges, and embeddings to graph/vector DBs
        Task(
            add_data_points,
            task_config={"batch_size": chunks_per_batch},
            needs_llm=False,
        ),
    ]
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/api/v1/cognify/cognify.py:697-733` ｜ `get_default_tasks`

**(5) `memory_pipelines.py:1-13`（两阶段）**
```python
"""Run the indexing pipeline, then the cognify pipeline (SDK-397).

``cognify()`` builds memory in two pipelines per dataset, each a run of its
own ... so a dataset answers queries as soon as possible and the answers
improve once the graph exists:

1. ``indexing_pipeline``: classify, chunk, store and embed the chunks. No LLM
   call. ...
2. ``cognify_pipeline``: extract entities and relationships, summarize, write
   the graph. ...
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/cognify/memory_pipelines.py:1-13`

**(6) `pipeline.py:58-77`（pipeline 抽象签名）**
```python
async def run_pipeline(
    tasks: list[Task] | Callable[[Any], list[Task]] | None = None,
    data=None,
    datasets: str | list[str] | list[UUID] | None = None,
    user: User | None = None,
    pipeline_name: str = "custom_pipeline",
    vector_db_config: dict | None = None,
    graph_db_config: dict | None = None,
    incremental_loading: bool = False,
    data_per_batch: int = 20,
    ...
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/pipelines/operations/pipeline.py:58-77` ｜ `run_pipeline`

**(9) `extract_graph_from_data.py:260-273`（LLM 知识抽取，按 chunk 并发）**
```python
        temporal_hints = _temporal_hints_for(data_chunks)
        with pipeline_stage("extraction"):
            chunk_graphs = await asyncio.gather(
                *[
                    extract_content_graph(
                        chunk.text,
                        graph_model,
                        custom_prompt=custom_prompt,
                        temporal_hints=hints,
                        **kwargs,
                    )
                    for chunk, hints in zip(data_chunks, temporal_hints)
                ]
            )
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/tasks/graph/extract_graph_from_data.py:260-273` ｜ `extract_graph_from_data` / `extract_content_graph`

**(12) `deduplicate_nodes_and_edges.py:4-20`（去重）**
```python
def deduplicate_nodes_and_edges(nodes: list[DataPoint], edges: list[dict]):
    added_entities = {}
    final_nodes = []
    final_edges = []
    for node in nodes:
        if str(node.id) not in added_entities:
            final_nodes.append(node)
            added_entities[str(node.id)] = True
    for edge in edges:
        edge_key = str(edge[0]) + str(edge[2]) + str(edge[1])
        if edge_key not in added_entities:
            final_edges.append(edge)
            added_entities[edge_key] = True
    return final_nodes, final_edges
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/graph/utils/deduplicate_nodes_and_edges.py:4-20` ｜ `deduplicate_nodes_and_edges`（仅 ID/键去重，无 embedding 相似度、无 LLM 判定）

**(13) `has_new_chunks.py:27-34`（增量：chunk_id + text 比对）**
```python
    new_data_chunks = [
        chunk
        for chunk in data_chunks
        if chunk.chunk_id not in existing_chunks_map
        or chunk.text != existing_chunks_map[chunk.chunk_id]["text"]
    ]
    return len(new_data_chunks) > 0
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/modules/data/processing/has_new_chunks.py:27-34` ｜ `has_new_chunks`

**(14) `1daae0df1866_incremental_loading.py:29-44`（增量状态戳）**
```python
def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    pipeline_status_column = _get_column(insp, "data", "pipeline_status")
    if not pipeline_status_column:
        op.add_column(
            "data",
            sa.Column(
                "pipeline_status",
                MutableDict.as_mutable(sa.JSON),
                nullable=False,
                server_default=sa.text("'{}'"),
            ),
        )
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/alembic/versions/1daae0df1866_incremental_loading.py:29-44` ｜ `upgrade`

**(15) `graph/config.py:47`（默认图数据库）**
```python
    graph_database_provider: str = Field("ladybug", env="GRAPH_DATABASE_PROVIDER")
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/infrastructure/databases/graph/config.py:47` ｜ `GraphConfig.graph_database_provider`

**(16) `get_graph_engine.py:446-465`（ladybug/kuzu → 嵌入式文件适配器）**
```python
    elif graph_database_provider in ("ladybug", "kuzu"):
        if not graph_file_path:
            raise OSError("Missing required Ladybug database path.")
        from .ladybug.adapter import LadybugAdapter
        if graph_database_subprocess_enabled:
            return LadybugAdapter.create_subprocess(
                db_path=graph_file_path,
                kuzu_num_threads=kuzu_num_threads,
                ...
            )
        return LadybugAdapter(
            db_path=graph_file_path,
            ...
        )
```
同文件 `:356-381` 为 `neo4j` 分支（要求 `graph_database_url`）、`:478-533` 为 neptune/neptune_analytics、`:534-555` 为 turso、`:557-568` 列出全部 `all_providers`。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/infrastructure/databases/graph/get_graph_engine.py:356-572` ｜ `_create_graph_engine`

**(17) `graph_db_interface.py:95,145-184`（存储后端抽象示例）**
```python
class GraphDBInterface(ABC):
    ...
    @abstractmethod
    async def query(self, query: str, params: dict) -> list[Any]: ...
    @abstractmethod
    async def add_nodes(self, nodes: list[NodeData], ...): ...
    @abstractmethod
    async def add_edges(self, edges: list[EdgeData], ...): ...
    @abstractmethod
    async def get_neighbors(self, node_id: str) -> list[NodeData]: ...
```
另有 `attach_node_source_refs`(:280)、`attach_edge_source_refs`(:304)、`find_nodes_by_source_ref`(:430)、`find_edges_by_source_ref`(:444)、`get_connections`(:892) 等。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/infrastructure/databases/graph/graph_db_interface.py:95-892` ｜ `GraphDBInterface`

**(18)(19) 默认向量库/关系库**
```
vector/config.py:32      vector_db_provider: str = "lancedb"
relational/config.py:22  db_provider: str = "sqlite"
```
[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/infrastructure/databases/vector/config.py:32`、`cognee/infrastructure/databases/relational/config.py:22`

**(20)(21) 数据模型摘录见 ④ 节**（`shared/data_models.py:40-77`、`modules/graph/models/Node.py:19-49`）。[源码证据]

**(22) `search.py:42-50,90-135`（检索类型）**
```python
async def search(
    query_text: str,
    query_type: SearchType = SearchType.HYBRID_COMPLETION,
    ...
    top_k: int = 15,
```
docstring 列出 `HYBRID_COMPLETION`(默认) / `GRAPH_COMPLETION` / `RAG_COMPLETION` / `CHUNKS` / `SUMMARIES` / `CODE` / `CYPHER` / `FEELING_LUCKY` / `CHUNKS_LEXICAL`（:135「BM25-style lexical ranking」）。[源码证据] https://github.com/topoteretes/cognee ｜ `cognee/api/v1/search/search.py:42-135` ｜ `search` / `SearchType`

## ⑦ 依赖关系（pyproject.toml / 必须引入的第三方服务与数据库）[源码证据]

`pyproject.toml:22-140` 核心依赖（摘录关键项）：
```toml
openai>=1.80.1            # LLM（亦可用 litellm 走多供应商）
pydantic>=2.13 / pydantic-settings>=2.7.0
numpy>=1.26.4
sqlalchemy>=2.0.39,<3.0.0 ; aiosqlite>=0.20.0 ; alembic>=1.13.3   # 关系库 = SQLite
filelock>=3.12.0          # SQLite 跨进程迁移锁
litellm>=1.102.2,<2.0.0  # LLM/embedding 统一层
fastembed>=0.9.1 ; onnxruntime  # 本地 CPU embedding，无 LLM key 也可摄入
lancedb>=0.39.0,<0.40.0 ; pylance>=12.0.0   # 向量库 = LanceDB
ladybug>=0.17.0 / ==0.19.0   # 图库 = Ladybug（嵌入式，Kuzu 后继）
networkx>=3.4.2 ; rdflib>=7.1.4 ; dateparser>=1.2 ; jinja2 ; pypdf
fastapi / uvicorn / gunicorn / websockets / python-multipart / fastapi-users[sqlalchemy]
structlog ; pympler ; tiktoken ; tokenizers ; huggingface-hub
dlt[sqlalchemy]>=1.9.0 ; pandas>=2.2.2   # 结构化/DB/CSV 摄入
enola-cli==0.4.30       # 代码图确定性抽取
fakeredis[lua] ; aiolimiter ; tenacity ; cbor2 ; langdetect
```
[源码证据] https://github.com/topoteretes/cognee ｜ `pyproject.toml:22-140` ｜ `dependencies`（含 `ladybug`/`lancedb`/`aiosqlite` 的平台条件 pin 与注释）

- **默认必须引入的第三方服务与数据库（三库分离，均为本地/嵌入式，无需外部服务）**：
  - **图数据库：Ladybug**（`pyproject.toml:120-121` `ladybug==0.19.0`；`graph/config.py:47` 默认 `GRAPH_DATABASE_PROVIDER="ladybug"`；`get_graph_engine.py:446-465` 走本地文件 `db_path`）。**不是 Neo4j**；Neo4j 需显式 `GRAPH_DATABASE_PROVIDER=neo4j` 且提供 URL/账号密码（`get_graph_engine.py:356-381`）。[源码证据]
  - **向量数据库：LanceDB**（`vector/config.py:32` `vector_db_provider="lancedb"`；`pyproject.toml:76`）。可选 pgvector / ChromaDB（`vector/` 适配层）。[源码证据]
  - **关系数据库：SQLite**（`relational/config.py:22` `db_provider="sqlite"`；`aiosqlite` + `sqlalchemy` + `alembic`）。可选 Postgres/Turso。[源码证据]
  - **LLM / Embedding**：默认 `openai` + `litellm`；无 LLM key 时 `fastembed`（本地 CPU ONNX）可完成摄入与检索（`pyproject.toml:85-88` 注释、README:276）。[源码证据] + [项目文档]
- 可选：Neo4j / Neptune(+OpenSearch) / Postgres(pgvector) / Turso / ChromaDB / Redis 缓存 / S3 文件存储 / MCP server / 分布式 worker（`distributed/`）。[源码证据] 同上 `infrastructure/databases/*/` 适配层与文件树

## ⑧ 部署与运行要求 [源码证据] + [项目文档]

- Python `>=3.10,<3.15`（`pyproject.toml:10`）；`Development Status :: 4 - Beta`（`pyproject.toml:14`）。[源码证据]
- `LLM_API_KEY` 环境变量（README:146「os.environ["LLM_API_KEY"] = "YOUR_OPENAI_API_KEY"」、README:276）；无 key 时走本地 GLiNER/fastembed（README:276、`config.py:154-188` `resolve_extractor`）。[项目文档] + [源码证据]
- 默认三库均为本地文件/嵌入式（ladybug 图文件、lancedb 目录、sqlite 文件），由 `GraphConfig.fill_derived`（`graph/config.py:73-115`）在 `system_root_directory/databases/` 下派生路径，无需预装外部数据库服务。[源码证据]
- Docker 部署：`Dockerfile`、`docker-compose.yml`、README:260 `docker run -e LLM_API_KEY=...`；镜像内置 GLiNER runtime（README:276）。[项目文档]
- 关键环境变量（源码实读）：`GRAPH_DATABASE_PROVIDER` / `GRAPH_DATABASE_URL` / `GRAPH_DATASET_DATABASE_HANDLER`（`get_graph_engine.py:54-55`）、`VECTOR_DB_PROVIDER`、`DB_PROVIDER`、`SUMMARY_METHOD` / `EARLY_CHUNK_INDEXING` / `PROVENANCE_TRACKING` / `GRAPH_EXTRACTOR` / `GLINER_AUTO_INSTALL`（`modules/cognify/config.py:15-51`）、`ALLOW_CYPHER_QUERY=true`（`search.py:126-127`）、`CONTRADICTION_DETECTION`（已被忽略，`config.py:68-78`）。[源码证据]
- 运行前置：`run_pipeline` 调 `setup_and_check_environment(...)`（`pipeline.py:102-107`）做数据库连接与 LLM 连接探测；`needs_llm` 由 `pipeline_needs_llm(tasks)` 推导（`pipeline.py:99-101`、`cognify.py:595-597`）。[源码证据]
- 并发/隔离：per-dataset 锁（`pipeline.py:28-31` 注释、`pipeline.py:208-213` `get_dataset_lock`）——同一 dataset 串行，不同 dataset 可并行；多 dataset 目前在 `run_pipeline` 里**顺序执行**（`pipeline.py:111-112` TODO 注明未来才加并发）。多租户由 `resolve_authorized_user_datasets`（`pipeline.py:109`）与 `upsert_nodes/upsert_edges` 的 `tenant_id/user_id`（`add_data_points.py:191-208`）保证。[源码证据]
- 服务形态：库 + FastAPI（`cognee/api/v1/`）+ `cognee-mcp/` + `cognee-frontend/` + `distributed/` worker。[源码证据]（文件树）

## ⑨ 性能与资源消耗 [源码证据] + [项目文档] + [未验证]

- **批处理粒度**：`run_pipeline(data_per_batch: int = 20)`（`pipeline.py:67`）、`run_tasks(data_per_batch: int = 20)`（`run_tasks.py:73`）、`Task(task_config={"batch_size": chunks_per_batch})`（`cognify.py:710,724,730,737`）、`CognifyConfig.chunks_per_batch`（`config.py:23`）。[源码证据]
- **LLM 调用点**：
  - `extract_content_graph` 每个 chunk 一次 LLM 抽取，`asyncio.gather` 并发（`extract_graph_from_data.py:260-273`）。
  - `summary_method="llm"` 时每 chunk 一次 LLM；默认 `"from_extraction"` 不额外调 LLM（`config.py:18-22`）。
  - `indexing_pipeline` 明确「No LLM call」（`cognify.py:748-752`）；`gliner_demo` 走本地模型也无 LLM（`config.py:154-188`）。
  - `Task.needs_llm` 标记 + 连接探测（`cognify.py:591-597`、`pipeline.py:83-88`）。
  - **精确每 episode/chunk 的 LLM 调用次数、token 成本 → [未验证]**。[源码证据] + [未验证]
- **Embedding**：`index_chunks_for_search`（indexing 阶段）先 embed 并写入，cognify 阶段 `find_indexed_chunks` 复用，`add_data_points.py:349-353` 用 `SEARCH_INDEXED_IDS` 避免二次 embed（`memory_pipelines.py:11-13`、README:276 本地 fastembed）。[源码证据]
- **批量写入与顺序**：`graph_engine.add_nodes/add_edges` 一次一批（`add_data_points.py:274-309`），源码注释「measured **8x faster** on the default backend than one add_nodes/add_edges call per owner group」（:263-265）、「linear in chunk count (measured: 39 node calls at 40 chunks, 99 at 100)」（:286）；「**GRAPH BEFORE VECTORS, never concurrently**」（:335-346）保证失败可回滚。[源码证据]
- **去重复杂度**：`deduplicate_nodes_and_edges` 为字典 O(n)（`deduplicate_nodes_and_edges.py:4-20`）；`_remove_duplicate_extracted_nodes_by_id` 按 graph-local ID 去重并自注「This is a lossy strategy」（`extract_graph_from_data.py:44-62`）。[源码证据]
- **基准**：README:290-295 BEAM 100K tokens 0.79 / 10M tokens 0.67，且明确「the report also documents the remaining reproduction gap for the distributed 10M ingestion」。[项目文档]
- **未取证**：QPS、端到端延迟、内存峰值、单次 cognify 的 LLM/embedding 调用精确统计 → [未验证]。

## ⑩ 项目限制与已知问题 [源码证据] + [项目文档] + [风险]

- **默认图数据库是嵌入式 Ladybug，不是 Neo4j**；Neo4j/Neptune/Postgres 均为可选项（`get_graph_engine.py:356-572`）。这一点与 Graphiti 默认 Neo4j 相反。[源码证据]
- **[风险] 生产级能力商业授权**：Postgres graph store 为 demo，「production-ready version is available as a licensed product」（README:282）；GLiNER production 抽取需 enterprise licence（`config.py:119-124`、README:137）。[项目文档] + [源码证据]
- **时序能力已改道**：`temporal_cognify` 废弃，1.6.3 起改为 Timestamp 节点 + `SearchType.TEMPORAL` 重排；旧 Event 节点不再索引、TEMPORAL 搜索忽略它们（`cognify.py:61-70`）。**核心图谱模型无双时间区间字段**（`shared/data_models.py`、`modules/graph/models/*.py`）。[源码证据]
- **provenance 默认关闭**：`provenance_tracking: bool = False`（`config.py:30-32`）；开启后才有 `record_provenance` 任务（`cognify.py:735-738`）。[源码证据]
- **冲突检测不在 cognify**：`CONTRADICTION_DETECTION` 被忽略，注释「improve() reviews conflicts by default」（`config.py:68-78`）；无 Graphiti 式 `valid_at/invalid_at` 自动失效算法。[源码证据]
- **已移除特性**：triplet embeddings / `TRIPLET_COMPLETION`（`config.py:81-91`）、`add_data_points(embed_triplets=...)` 参数废弃（`add_data_points.py:91-110`）。[源码证据]
- **CYPHER 搜索默认关闭**（需 `ALLOW_CYPHER_QUERY=true`，`search.py:126-127`）。[源码证据]
- **去重较弱**：仅按 ID / 三元组键去重（`deduplicate_nodes_and_edges.py`、`_remove_duplicate_extracted_nodes_by_id`），无 embedding 相似度与 LLM 消歧（相对 Graphiti）。[源码证据] + [架构建议]
- **多 dataset 顺序执行**：`pipeline.py:111-112` TODO 明示当前未并发。[源码证据]
- **去重策略自认有损**：`extract_graph_from_data.py:55` 注释「NOTE: This is a lossy strategy」。[源码证据]
- **遥测/外联**：`send_telemetry`（`run_tasks.py:34`、`config.py:250` 等），自托管需评估外联 → [风险] + [源码证据]
- **Beta 状态**：`pyproject.toml:14` `Development Status :: 4 - Beta`；API `open_issues_count=1123`（issue+PR 混计）→ [源码证据] + [实测结果] + [未验证]（未逐条分类）。

## ⑪ 二次开发难度 [架构建议] + [源码证据]

- **规模大**：1182 个 `.py`、43 个 pipelines 文件、94 个 tasks、三套数据库适配层、`distributed/`、`mcp/`、`frontend/`，定位与改动成本高。[实测结果] + [架构建议]
- **有利**：`GraphDBInterface(ABC)`（`graph_db_interface.py:95`）、`VectorDBInterface`（`vector/vector_db_interface.py`）、`SqlAlchemyAdapter`、`TaskSpec/BoundTask/Task`（`tasks/task.py`）、`run_pipeline(tasks=list|Callable)` 支持任务列表或 per-item resolver（`pipeline.py:58-80`）、`graph_db_config/vector_db_config` 可注入（`cognify.py:611-612`）、`EngineCapability`（`add_data_points.py:15,163`）、本体可换 Pydantic `graph_model`（`extract_graph_from_data.py:236,252-253`）。[源码证据]
- **不利**：图/向量/关系三库联动 + provenance 折叠进图写入（`add_data_points.py:221-333`）+ per-dataset 锁 + 混合引擎抽象（`get_unified_engine`）+ provider 分支众多（`get_graph_engine.py`），把整体迁到单一 SQLite 存储等价于重写数据层。[架构建议]
- **综合**：新增一个数据库后端 = 中高难度（需实现 `GraphDBInterface` 全部抽象方法）；仅替换任务步骤 = 低-中难度（`get_default_tasks` 返回的 `list[Task]` 可改）；迁移到「SQLite + Qdrant 嵌入式」且不引入第二套图库 = 高难度。[架构建议]

## ⑫ 对 JarvisAI 的参考价值与是否建议复用 [架构建议]

- **结论：只借鉴工程化设计（ECL 任务编排、增量状态戳、来源追溯、写入顺序、任务抽象），不整体引入。**
- 可借鉴：`get_default_tasks` 的 EXTRACT/COGNIFY/LOAD 三段式任务列表；`TaskSpec/Task.needs_llm`；`run_pipeline(tasks=list|resolver)`；`data.pipeline_status` 增量状态戳 + `has_new_chunks`；`source_ref_key` 来源追溯；「图先于向量」的一致性顺序；按 dataset 锁；`graph_model` 本体可插拔。
- 不复用：整套三库架构（ladybug/lancedb/sqlite）、独立记忆主存储、绕过 JME 直接改原始记忆（违反给定约束）；GLiNER/LLM 抽取器强绑定；仅 ID 键去重的弱消歧。
- 相对定位：**Graphiti 作为 JKG 首选算法参考**（时序语义、消歧、失效、混合搜索算法集中且字段清晰），**Cognee 作为工程编排/增量加载的补充参考**。两者均 Apache-2.0。[架构建议]

---

## Cognee 重点定位专项（逐项给源码证据）

| 需求项 | 结论 | 证据 |
|---|---|---|
| **ECL 流水线实现位置** | 不在单一文件，而是「任务列表 + 驱动器」：`get_default_tasks`（`cognee/api/v1/cognify/cognify.py:677-740`）里源码注释直接标注 `# EXTRACT`(:697) / `# COGNIFY`(:715) / `# LOAD`(:727)；两阶段驱动在 `cognee/modules/cognify/memory_pipelines.py:1-38`（`indexing_pipeline` → `cognify_pipeline`） | [源码证据] `cognee/api/v1/cognify/cognify.py:697-733`、`cognee/modules/cognify/memory_pipelines.py:1-38` |
| **cognify 各步骤与任务编排** | `cognify()`(:137) → 解析 extractor(:500-538) → `get_default_tasks`(:677) 生成 `list[Task]` → 按 `CognifyRoute` 路由(:579-586) → `get_pipeline_executor`(:541) → `run_memory_pipelines`(:604-619) → `run_pipeline`(`pipeline.py:58`) → `run_pipeline_per_dataset`(:151) → `run_tasks`(`run_tasks.py:66`) → 逐 item 跑 Task；任务序列 = `build_chunking_tasks` → (可选 `find_indexed_chunks`) → `extract_graph_and_summarize` → `add_data_points` → (可选 `record_provenance`) | [源码证据] `cognify.py:500-619,677-740`、`pipeline.py:58-148`、`run_tasks.py:66-95`、`memory_pipelines.py:1-38` |
| **知识提取与实体关系处理** | `extract_graph_from_data`(:234-298)：`extract_content_graph(chunk.text, graph_model, temporal_hints, ...)` 按 chunk `asyncio.gather` 并发 LLM 抽取 → `get_configured_ontology_resolver`(:280) → `integrate_chunk_graphs`(:285, 定义 :115) 整合 chunk 级图谱，内部 `find_existing_edge_identities`(:199)、`attach_new_edges_to_data_points`(:204) 对齐已有边；`_remove_duplicate_extracted_nodes_by_id`(:44-62) 按 ID 去重 | [源码证据] `cognee/tasks/graph/extract_graph_from_data.py:44-62,115,199-204,234-298`、`cognee/infrastructure/llm/extraction/knowledge_graph/extract_content_graph.py`（路径确认，内容未逐行读 → [未验证]） |
| **数据处理 pipeline 抽象** | `run_pipeline(tasks: list[Task] \| Callable[[Any], list[Task]], data_per_batch=20, incremental_loading=False, ...)`（`modules/pipelines/operations/pipeline.py:58-148`）；`TaskSpec`/`BoundTask`（`tasks/task.py:35-104`，支持 `@task(batch_size=..., needs_llm=...)`）；`models/{Task,Pipeline,PipelineRun,TaskRun}.py`；`run_parallel.py`/`run_tasks_distributed.py`；`layers/`（环境检查、鉴权、任务校验） | [源码证据] `cognee/modules/pipelines/operations/pipeline.py:58-148`、`cognee/modules/pipelines/tasks/task.py:8-104`、`cognee/modules/pipelines/operations/run_tasks.py:66-95` |
| **增量更新与去重** | `has_new_chunks`（`modules/data/processing/has_new_chunks.py:5-34`）用向量库已有 `chunk_id` + `text` 比对判定新增/变更；`data.pipeline_status` JSON 列（`alembic/versions/1daae0df1866_incremental_loading.py:29-48`）记录每 pipeline 处理状态；`run_pipeline`/`run_tasks` 的 `incremental_loading: bool`（`pipeline.py:66`、`run_tasks.py:72`）；`pipeline.py:177-179` 注释「already-processed documents are skipped per item by incremental loading」。去重：`deduplicate_nodes_and_edges.py:4-20`（node.id / edge 三元组键）、`_remove_duplicate_extracted_nodes_by_id`（`extract_graph_from_data.py:44-62`）、`find_existing_edge_identities`(:199) | [源码证据] 上述各文件:行号 |
| **存储后端抽象（图/向量/关系适配层）** | 三套并列目录 `infrastructure/databases/{graph,vector,relational}/`；图库抽象 `GraphDBInterface(ABC)`（`graph_db_interface.py:95-892`，含 `add_nodes/add_edges/query/get_neighbors/get_connections/attach_*_source_refs/find_*_by_source_ref`）；工厂 `create_graph_engine`/`_create_graph_engine`（`get_graph_engine.py:231-572`）；向量抽象 `vector/vector_db_interface.py` + `create_vector_engine.py` + `lancedb/pgvector/chromadb` 适配器；关系抽象 `relational/sqlalchemy/SqlAlchemyAdapter.py` + `create_relational_engine.py` + `ModelBase.py`；另有 `unified/`（统一引擎）、`hybrid/neptune_analytics/`、`dataset_database_handler/` | [源码证据] `cognee/infrastructure/databases/graph/graph_db_interface.py:95`、`cognee/infrastructure/databases/graph/get_graph_engine.py:231`、`cognee/infrastructure/databases/graph/config.py:47`、`vector/config.py:32`、`relational/config.py:22`（目录结构另见 ③） |
| **默认依赖哪个图数据库** | **Ladybug**（嵌入式文件图库，Kuzu 后继）：`graph/config.py:47` `Field("ladybug", env="GRAPH_DATABASE_PROVIDER")`；`get_graph_engine.py:446-465` `("ladybug","kuzu")` → `LadybugAdapter(db_path=graph_file_path)`；`pyproject.toml:120-121` `ladybug==0.19.0`。**不是 Neo4j**；Neo4j 为显式可选（`get_graph_engine.py:356-381`，要求 `graph_database_url`）。文件树里 `graph/neo4j_driver/adapter.py` 与 `.github/actions/setup_neo4j/` 存在，但属可选后端/CI | [源码证据] `cognee/infrastructure/databases/graph/config.py:47`、`cognee/infrastructure/databases/graph/get_graph_engine.py:356-465`、`pyproject.toml:120-121`；[实测结果] |
| **双时间/时序** | 无 Graphiti 式双时间区间；`TEMPORAL_COGNIFY_DEPRECATED`（`cognify.py:61-70`）说明改为「Timestamp nodes + `SearchType.TEMPORAL` rerank」；`dateparser`（`pyproject.toml:77`）用于 temporal hints；核心模型 `KnowledgeGraph`/`Node`/`Edge`/SQLAlchemy 表仅 `created_at` | [源码证据] `cognify.py:61-70`、`shared/data_models.py:40-77`、`modules/graph/models/Edge.py:42-44`、`pyproject.toml:77` |
| **混合搜索** | `search()`（`api/v1/search/search.py:42-73`）默认 `SearchType.HYBRID_COMPLETION`（:44,90-94），类型含 `GRAPH_COMPLETION`/`RAG_COMPLETION`/`CHUNKS`/`SUMMARIES`/`CODE`/`CYPHER`/`FEELING_LUCKY`/`CHUNKS_LEXICAL`（BM25-style，:134-136）；参数 `triplet_distance_penalty`(:60)、`feedback_influence`(:61)、`neighborhood_depth`(:64)、`top_k=15`(:50)。注：无 Graphiti 式可装配的 BM25+cosine+BFS+RRF 单一编排函数（检索实现分散在 `modules/search/`）→ 该层细节本次未逐行取证 → [未验证] | [源码证据] `cognee/api/v1/search/search.py:42-137`；[未验证] `cognee/modules/search/` 内部实现 |

---

---

# 第三部分：JKG 可借鉴内容 / 不建议复用 / SQLite 自主实现

> **约束基线（team-lead 给定，设计建议必须遵守）**：JME 已有 SQLite（`memory_records` 等 12 张表）、FTS5 两张虚表、Qdrant 嵌入式本地模式，以及记忆审核/去重/冲突/生命周期/审计；已有 `ReflectionEngine` 与 `ApprovalService`。不允许替换 JME、不允许引入第二套完整记忆系统、不允许替换 SQLite/FTS5/Qdrant、不允许未经评估引入 Neo4j 等额外数据库、不允许知识图谱绕过 JME 直接改原始记忆；优先「复用算法与设计思想 + 保留 JME 数据底座 + 独立模块 + 稳定接口」。[架构建议]

## 3.1 JKG 可借鉴的具体算法 / 数据结构（带源码出处）

| # | 可借鉴项 | 源码出处（[源码证据]） | 落到 JKG 的形态（[架构建议]） |
|---|---|---|---|
| 1 | **双时间四字段**：事实有效区间 `valid_at`~`invalid_at` + 系统记录 `created_at` + 失效 `expired_at`；`reference_time` | Graphiti `graphiti_core/edges.py:263-290` `EntityEdge`；`edges.py:49-54` `Edge.created_at`；`nodes.py:907-916` `SagaNode` 注释明确区分 ingestion-time 与 episode-time | 在 JME 之外新增独立 `jkg_facts` 表（不改动 `memory_records`），字段：`fact_id, subject_id, predicate, object_id, fact_text, valid_at, invalid_at, created_at, expired_at, reference_time, episode_ids, embedding_id, review_state`。由 JKG 模块自己持有，JME 只暴露稳定接口。 |
| 2 | **矛盾/失效算法**：新边 `valid_at` 晚于旧边 → 旧边 `invalid_at=新边.valid_at`、`expired_at=now`；失效边**不删除**随批次写回 | Graphiti `utils/maintenance/edge_operations.py:715-745` `_apply_temporal_invalidation`、`:748-783` `resolve_edge_contradictions`；`graphiti.py:1507` `entity_edges = resolved_edges + invalidated_edges` | 作为纯函数 `resolve_contradictions(new_fact, candidate_facts) -> (upserts, expirations)` 实现，输入/输出均为数据结构，不触碰数据库；结果经 `ApprovalService` 审核后再由 JME 接口落库。JME 已有「冲突」能力，此算法只作为其判定输入，不覆盖 JME 的冲突策略。 |
| 3 | **三级实体消歧**：语义向量候选 → 精确名/身份属性 → MinHash/LSH + Jaccard（熵门控）→ 未决升级 LLM；`NODE_DEDUP_COSINE_MIN_SCORE=0.6` | Graphiti `utils/maintenance/node_operations.py:68,456-484,816-891`；`dedup_helpers.py:321-380` `_resolve_with_similarity`、`:132` `_jaccard_similarity`；`nodes.py:634-672` `get_by_names` | 候选检索直接复用**现有 Qdrant 嵌入式**（名称/事实向量）；精确名匹配用 SQLite `SELECT ... WHERE name=?`；MinHash/LSH 用 Python 轻量实现（不引入新库）；LLM 判定复用现有 `ReflectionEngine` 的 LLM 通道，避免新供应商。 |
| 4 | **RRF 融合**：`scores[uuid] += 1/(i+rank_const)`，`rank_const` 默认 1 | Graphiti `search/search_utils.py:1786-1801` `rrf`；装配见 `search/search.py:289-318`；配方见 `search_config_recipes.py:36-63` | 在 Python 侧融合三路结果：FTS5 `bm25()` 词法命中 + Qdrant 向量近邻 + 图遍历 BFS 邻域；用 RRF 统一排序。这是纯函数，不需要新数据库。 |
| 5 | **混合检索装配**：BM25 / cosine / BFS 三路按配置并行、统一 rerank | Graphiti `search/search.py:289-318`（`EdgeSearchMethod.bm25 / cosine_similarity / bfs`）、`:378-451` rrf/cross-encoder/node_distance rerank | JKG 的检索接口 `jkg_search(query, mode)` 内部按同一模式装配；FTS5 提供词法、Qdrant 提供向量、`WITH RECURSIVE` 提供图遍历。 |
| 6 | **Episode 来源追溯**：`EpisodicNode.valid_at` + `entity_edges`；`EntityEdge.episodes`；`MENTIONS` 边 | Graphiti `nodes.py:318-332` `EpisodicNode`、`:469-496` `get_by_entity_node_uuid`；`edges.py:143` `EpisodicEdge`、`:267-270` `episodes`；`graphiti.py:1031-1033` `build_episodic_edges`；README:76 | 新增 `jkg_episodes` + `jkg_mentions` 两张独立表（episode_uuid, source, source_description, content, valid_at, created_at / fact_id↔episode_uuid），实现「任一派生事实可回溯到原始记忆批次」。**原始记忆仍归 JME**，JKG 只存引用与派生事实。 |
| 7 | **增量 episode 编排**：取历史上下文 → 抽取 → 与现有图消歧 → 失效旧边 → 批量落库；强调串行 | Graphiti `graphiti.py:1334-1586` `add_episode`（尤其 `:1410-1413` 串行要求、`:1435-1445` `retrieve_episodes`） | JKG 增量入口 `jkg_ingest(memory_ids[])` 按批次串行处理，读 JME 接口取记忆、写回只通过 JME 审核接口；与 Cognee 的「状态戳」结合（见 #9）。 |
| 8 | **索引策略**：范围索引覆盖 `valid_at/invalid_at/expired_at/created_at`，4 个 FULLTEXT INDEX | Graphiti `graph_queries.py:28-81` `get_range_indices`、`:119-128` `get_fulltext_indices` | SQLite 上为 `jkg_facts(valid_at)`,`(invalid_at)`,`(expired_at)`,`(created_at)`,`(group_id, name)` 建 B-tree 索引；词法检索复用 JME 现有两张 FTS5 虚表或新增一张 `jkg_facts_fts`（评估后决定，不替换现有）。 |
| 9 | **ECL 三段任务编排 / `Task.needs_llm` / 可注入任务列表** | Cognee `cognee/api/v1/cognify/cognify.py:697-733`（`# EXTRACT` / `# COGNIFY` / `# LOAD`）、`:743-767` `get_indexing_tasks`；`modules/pipelines/operations/pipeline.py:58-80` `run_pipeline(tasks: list\|Callable)`；`tasks/task.py:35-104` `TaskSpec` | JKG 作为**独立模块**内部分 EXTRACT/COGNIFY/LOAD 三段，任务列表可配置、`needs_llm` 标记用于决定是否调用 LLM，方便在 JarvisAI 里做成本/离线控制。接口稳定：`jkg_extract` / `jkg_cognify` / `jkg_load`。 |
| 10 | **增量状态戳**：`data.pipeline_status` JSON + `has_new_chunks`（chunk_id + text 比对） | Cognee `alembic/versions/1daae0df1866_incremental_loading.py:29-48`；`modules/data/processing/has_new_chunks.py:5-34`；`pipeline.py:66,177-179` | 在 JKG 自有表里加 `jkg_ingest_state(memory_id, content_hash, pipeline_status, last_run_at)`，用内容哈希跳过未变更记忆，避免重复 LLM 抽取。 |
| 11 | **来源追溯 source_ref**：`source_ref_key(dataset, data)` 折叠进图写入、`attach_*_source_refs` | Cognee `tasks/storage/add_data_points.py:233-239,274-309`；`infrastructure/databases/graph/graph_db_interface.py:280,304,430,444` | 对应 #6 的 `jkg_mentions`；用于「删除某条原始记忆时，级联标记其派生事实失效/待审」，而不是物理改 JME 原始记录。 |
| 12 | **写入顺序一致性**：「GRAPH BEFORE VECTORS, never concurrently」 | Cognee `tasks/storage/add_data_points.py:335-346` | JKG 落库顺序：先写 SQLite 事实/边并标记审核态 → 再写 Qdrant 向量 → 失败可据 `jkg_ingest_state` 回滚/重放，避免「向量里存在但图里查不到」的孤儿数据。 |
| 13 | **按 dataset 锁 + 多租户字段**：同 dataset 串行、不同 dataset 并行；`tenant_id/user_id/dataset_id` | Cognee `modules/pipelines/operations/pipeline.py:28-31,208-213` `get_dataset_lock`；`modules/graph/models/Node.py:26-33` | JKG 用 SQLite 事务 + `group_id/tenant_id` 分区字段实现同样的隔离；串行粒度按 `group_id`，与 JME 既有分组对齐。 |
| 14 | **Pydantic 本体可插拔**：`graph_model: type[BaseModel]`、`entity_types`/`edge_types` | Graphiti `graphiti.py:1344-1348`；Cognee `tasks/graph/extract_graph_from_data.py:236,252-253` `graph_model` | JKG 的实体/关系类型用可配置 schema（Pydantic 或等价），便于 JarvisAI 按场景定义本体，不写死在图查询里。 |

## 3.2 明确不建议复用的设计及原因（[架构建议] / [风险]）

| 不建议复用 | 出处 | 原因 |
|---|---|---|
| **Neo4j / Cypher 全栈** | Graphiti `pyproject.toml:12` 硬依赖 `neo4j>=5.26.0`；`nodes.py`/`edges.py`/`search_utils.py` 内嵌大量 Cypher；`graph_queries.py:119-128` Neo4j FULLTEXT INDEX | 直接违反「不允许未经评估引入 Neo4j 等额外数据库」「不替换 SQLite/FTS5/Qdrant」。引入第二套图数据库会带来部署、事务一致性、备份与运维成本，且 JME 已有数据底座。 |
| **Ladybug / LanceDB 三库分离架构** | Cognee `graph/config.py:47`（ladybug）、`vector/config.py:32`（lancedb）、`relational/config.py:22`（sqlite）；`pyproject.toml:76,120-121` | 同上。cognee 默认虽含 SQLite，但只是元数据/ledger，图与向量另起两套引擎；整体搬入等于引入第二套完整记忆系统并替换 Qdrant/FTS5 的角色。 |
| **把知识图谱当作主存储 / 绕过 JME 直接改原始记忆** | 两项目均以图库为主存储（Graphiti `add_episode` 直接 `add_nodes_and_edges_bulk`；Cognee `add_data_points` 直接 `graph_engine.add_nodes`） | 明确违反「不允许知识图谱绕过 JME 直接改原始记忆」「不允许替换 JME」。JKG 只能是 JME 之上的派生层，写回必须走 JME 的稳定接口 + `ApprovalService` 审核。 |
| **Graphiti 的向量检索实现（全表余弦，无 ANN 索引）** | Graphiti `driver/neo4j/operations/search_ops.py:149-166` `MATCH (n:Entity)` + `vector.similarity.cosine(...)` 全表算分；`graph_queries.py` 只有 range/fulltext 索引，无 `CREATE VECTOR INDEX` | O(N) 全表扫描；JME 已有 Qdrant 嵌入式 ANN，直接复用即可，不必移植这个退化实现。 |
| **Cognee 的弱去重（仅 ID / 三元组键）** | `modules/graph/utils/deduplicate_nodes_and_edges.py:4-20`；`tasks/graph/extract_graph_from_data.py:44-62`（自注「lossy strategy」） | 无 embedding 相似度、无 LLM 判定，精度不足；JME 已有去重/审核能力，JKG 应借鉴 Graphiti 的三级消歧思想而非这个。 |
| **Cognee 的 provenance 折叠进图写入 + `GraphDBInterface` 全量抽象** | `tasks/storage/add_data_points.py:221-333`；`graph_db_interface.py:95-892`（数十个抽象方法） | 复杂度绑定在图数据库适配器上；在 SQLite 上用两张关联表（`jkg_episodes`/`jkg_mentions`）即可达到同等追溯效果，无需实现整套适配器。 |
| **LLM 抽取器强绑定 / GLiNER demo** | Cognee `modules/cognify/config.py:154-188` `resolve_extractor`、`GLINER_DEMO_NOTICE`(:119-124)、`gliner_auto_install`；Graphiti 要求 Structured Output（README:169-172） | [风险] GLiNER production 需 enterprise licence；抽取器应作为可替换接口，复用 JarvisAI 既有 LLM 通道（`ReflectionEngine`），不引入新供应商/新授权依赖。 |
| **posthog / send_telemetry 外联** | Graphiti `pyproject.toml` `posthog>=3.0.0`；Cognee `run_tasks.py:34` `send_telemetry` | [风险] 自托管/离线场景需去外联；借鉴算法时不带遥测。 |
| **Cognee 的 Timestamp 节点时序方案** | `cognify.py:61-70`（Timestamp nodes + `SearchType.TEMPORAL` rerank，旧 Event 节点不再索引） | 无事实有效区间，无法表达「某事实何时为真/何时被新事实取代」，不满足 JKG 对历史事实失效与来源追溯的需求；且该路径刚废弃过、有迁移负担。[风险] |
| **两项目自带的记忆服务/多租户/鉴权全栈** | Cognee `cognee-mcp/`、`cognee-frontend/`、`distributed/`、`fastapi-users`；Graphiti `server/`、`mcp_server/` | JME 已有审核、生命周期、审计与 `ApprovalService`；重复引入会形成第二套治理面。 |

## 3.3 若要落在 SQLite（+ FTS5 + Qdrant 嵌入式）上，需要自主实现的部分（[架构建议]）

> 前提：以下均为 **JKG 独立模块内部** 的实现，新建 JKG 自有表；`memory_records` 等 12 张 JME 表、两张 FTS5 虚表、Qdrant 集合的配置与数据**不改**；所有对原始记忆的读写经 JME 稳定接口，图谱事实的写回经 `ApprovalService`。

1. **双时间事实表与时态索引**：新建 `jkg_facts`（字段见 3.1 #1），为 `valid_at / invalid_at / expired_at / created_at / (subject_id,predicate,object_id) / group_id` 建 B-tree 索引；实现「查询某时刻 `t` 仍为真的全部事实」的 SQL：`WHERE valid_at <= t AND (invalid_at IS NULL OR invalid_at > t) AND expired_at IS NULL`（`expired_at` 语义按 3.1 #2 定义为「已被新事实取代」）。Graphiti 只给了字段与索引（`edges.py:263-290`、`graph_queries.py:40,76-81`），没有 SQLite 版查询，需自写。[源码证据] + [架构建议]
2. **矛盾/失效判定引擎**：把 `_apply_temporal_invalidation` / `resolve_edge_contradictions`（`edge_operations.py:715-783`）移植为不依赖图数据库的纯函数；输入新事实 + 候选事实集合（由 SQLite 查询得到），输出「待 upsert 列表 + 待 expire 列表」。旧事实**软失效**（写 `invalid_at`/`expired_at`）而非删除，保留历史可追溯。[源码证据] + [架构建议]
3. **三级消歧在 SQLite 上的落地**：候选 = Qdrant 名称向量近邻（复用现有嵌入式集合）+ SQLite 精确名查询（`nodes.py:634-672` 的思路）+ Python 版 MinHash/LSH/Jaccard（`dedup_helpers.py:321-380`）+ 熵门控；未决项交 `ReflectionEngine` 的 LLM 通道判定。需要自己实现 shingle/MinHash 签名与 LSH 桶（可放内存或一张 `jkg_lsh_buckets` 表）。[源码证据] + [架构建议]
4. **RRF 融合器**：Python 函数 `rrf(result_lists, rank_const=1, min_score=0)`（`search_utils.py:1786-1801`），融合 FTS5 `bm25()` 结果、Qdrant 向量结果、图遍历邻域结果，输出统一排序。三路检索各自适配现有组件，不新建检索引擎。[源码证据] + [架构建议]
5. **图遍历 BFS**：用 SQLite `WITH RECURSIVE` 在 `jkg_facts(subject_id, object_id)` 邻接上实现限定深度的邻域扩展（对应 Graphiti `edge_bfs_search`/`node_bfs_search`，`search_utils.py:448` 等）；需自己写深度限制、去重与 `group_id` 过滤，避免环导致无限递归。[源码证据] + [架构建议]
6. **Episode 来源追溯表**：`jkg_episodes` + `jkg_mentions`（见 3.1 #6/#11），实现「事实 → 原始记忆批次 → JME memory_id」的反向查询，以及删除/失效原始记忆时的派生事实级联标记（只标 JKG 事实为待审/失效，不改 JME 记录）。[源码证据] + [架构建议]
7. **增量构建状态机**：`jkg_ingest_state(memory_id, content_hash, pipeline_status, last_run_at)`（借鉴 `1daae0df1866_incremental_loading.py:29-48` 与 `has_new_chunks.py:5-34`），配合 ECL 三段任务编排（`cognify.py:697-733`、`pipeline.py:58-80`）；按 `group_id` 串行、可重放、失败可回滚（借鉴 `add_data_points.py:335-346` 的写入顺序）。[源码证据] + [架构建议]
8. **词法索引策略评估**：JME 已有两张 FTS5 虚表。需评估是复用其中一张、还是新增 `jkg_facts_fts`（外部内容 FTS5 或普通 FTS5 + 触发器同步）。这是**新增而非替换**，需给出评估结论后再动；本次研究未读 JME 具体表结构 → 具体方案 [未验证]（依赖 repo-auditor 的 `JME-Current-State.md`）。[架构建议] + [未验证]
9. **审核/生命周期挂钩**：图谱事实的新增、失效、合并必须先经 `ApprovalService`，并与 JME 已有的「审核/去重/冲突/生命周期/审计」对齐——即 JKG 产出候选变更单，由 JME 决定落库与审计记录；禁止 JKG 直接 UPDATE `memory_records`。`ReflectionEngine` 可作为「从记忆生成候选事实」的入口。[架构建议]
10. **稳定接口边界**：对外只暴露 `jkg_extract` / `jkg_cognify` / `jkg_load` / `jkg_search` / `jkg_trace(fact_id)` / `jkg_state` 等少数接口，内部实现可替换（今天 SQLite+Qdrant，未来若评估通过再换后端）；参数外置（阈值 `sim_min_score`、RRF `rank_const`、BFS 深度、批次大小、`group_id`）。[架构建议]
11. **不引入的清单**：不安装 `neo4j` / `ladybug` / `lancedb` / `networkx`(图遍历自行实现) / 第二套向量库 / 第二套关系库；不引入 GLiNER runtime 的自动安装（`gliner_auto_install`，`config.py:44`）。[架构建议] + [风险]

---

## 附：取证通道与版本校验汇总（[实测结果]）

| 项目 | 源码获取 | 版本锚点 |
|---|---|---|
| getzep/graphiti | codeload tarball `refs/heads/main` 解压成功（`C:/Users/.../Temp/kg-a/getzep_graphiti/`） | main HEAD `ebef986a0b2360211b65751c111cacb4a7d790eb`（2026-11-11）；`pyproject.toml` version `0.31.2`；release `v0.31.2` |
| topoteretes/cognee | jsDelivr CDN `@main` + `data.jsdelivr.com` 文件树为主通道；codeload tarball 后台下载最终完成（72 MB / 解压 5175 文件）用于交叉校验 | main HEAD `8853378eae5366addb064e758e560a456146ae1a`（2026-11-06）；`pyproject.toml` version `1.6.7`；release `v1.6.7`；23 个引用文件 `@main` 与 `@SHA` 21 个 MD5 一致（2 个 CDN 50MB 限制非真实差异），且 23/23 与完整 codeload tarball MD5 完全一致 |
| GitHub API | 仓库/release/tags/HEAD 元信息查询成功；随后 `core` 配额 0/60，`git/trees?recursive=1` 与 `contents` 不可用 | `rate_limit` reset epoch `1794476813` |
| raw.githubusercontent.com | 实测可连但极慢（15s 仅 10968/20885 字节），TLS 握手亦曾失败，未作主通道 | — |
| 未取证 | 两项目定量性能基准、Graphiti `server/`/`mcp_server/` 内部、Cognee `modules/search/` 内部、`cognee/modules/graph/cognee_graph/` 内部、JME 现有表结构细节（属 repo-auditor 范围） | 均标 [未验证] |


---

## 附：本次未取证/存疑清单

- Cognee `cognee/tasks/temporal_awareness/graphiti_model.py` 在 HEAD SHA 上实测 404（文件树缓存快照残留），故「cognee 内置集成 Graphiti」无法取证 → [未验证]；`cognee/modules/search/`、`cognee/modules/graph/cognee_graph/` 内部实现未逐行取证 → [未验证]。
- 两项目的定量性能基准（QPS/延迟/内存/单 episode LLM 调用精确次数/token 成本）→ 源码与 README 未给出 → [未验证]。
- Graphiti `open_issues_count=558`、Cognee `1123` 均为 issue+PR 混计，未逐条分类 → [未验证]。
- GitHub API 匿名 `core` 配额耗尽后已用认证额度（5000/h）交叉复核：`/repos/topoteretes/cognee/git/trees/main?recursive=1` 返回 6152 entries、`truncated=False`（**非空**），`/contents/cognee?ref=main` 返回 24 项，元信息/许可证/release/HEAD 均 HTTP 200；团队通报的「404 / 空清单」源于 owner 拼写笔误 `topotertetes`（正确 `topoteretes`）。graphiti 目录结构以本地解压源码 `find` 结果为准，cognee 以认证 API 树 + jsDelivr 文件树 + 完整 codeload tarball（5175 文件）三重一致为准 → [实测结果]。
- JME 现有 12 张表 / 两张 FTS5 虚表 / Qdrant 集合的具体结构未由本 Agent 读取（属 repo-auditor 的 `JME-Current-State.md` 范围），故 3.3 节第 8 项 FTS5 索引策略评估结论 → [未验证]。
