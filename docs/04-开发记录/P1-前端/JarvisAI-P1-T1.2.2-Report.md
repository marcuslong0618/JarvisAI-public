# JarvisAI P1 — T1.2.2 独立代码审核问题整改报告

> 执行日期：2026-11-09  
> 阶段：P1 / T1.2.2  
> 依据：ChatGPT 独立源码审核发现的问题；`docs/spec/08-安全设计.md`、`docs/spec/09-测试方案.md`  
> 结论：**T1.2.2 整改完成**。日志脱敏、密钥扫描、Jest 配置核查、Git 忽略规则均已处理；P0 安全测试全部通过。T1.2 遗留的 npm 镜像可选包问题仍需人工确认，不阻塞本次安全整改。

---

## 1. 执行摘要

### 完成情况

- [x] P0：日志脱敏支持对象递归、嵌套对象、数组、字段名识别
- [x] P0：保留 `sk-`、`Bearer`、长十六进制字符串脱敏
- [x] P0：循环引用、序列化异常、Error 对象安全处理
- [x] P0：生产环境保持静默日志
- [x] P1：密钥扫描增加 API Key / Secret / Token / Authorization / Password / PEM / 数据库连接串规则
- [x] P1：移除“普通注释跳过整行”的旧逻辑
- [x] P1：核查 Jest 配置与 `@/` 路径映射
- [x] P2：`.gitignore` 增加 `*.sqlite` / `*.sqlite3` / `*.sqlite-wal` / `*.sqlite-shm`
- [x] TypeScript、Jest、密钥扫描、Expo Doctor 全部执行

### 阻断问题

本次整改未发现新的阻断问题。

### 是否可以进入 T1.3

**建议在用户与 ChatGPT 审核本报告、并确认 T1.2 的 npm 镜像遗留问题后进入 T1.3。** 本次整改本身未发现需要阻断 T1.3 的问题。

---

## 2. 修改前后文件清单与 SHA256

### 2.1 修改文件

备份目录：

`<HOME>\AppData\Local\Temp\jarvis-t1.2.2-backup`

| 文件 | 修改前 SHA256 | 修改后 SHA256 |
|---|---|---|
| `src/utils/redact.ts` | `9F9A53C71A26753F502E62D06080DD9ADFBCC30529AA513BB200445F8EFB9E61` | `0F63A46B691A18CF99ABE1520736191D728A97FF12011AF7C3AB8F2B723E93B2` |
| `src/utils/logger.ts` | `DC7F78970526EB7B955CAAD2BBF080BF2509D0364E35D4D38B8652D15525500E` | `600E17D85E443795E990203BEF94C5511C092DE7CC908D76260F8EC5C2018AE4` |
| `tests/unit/redact.test.ts` | `5C3AB9D360388890023C5CA6166D291ECF07D56AE4CA4C97F16736F7C0A33163` | `6B6145B439AE4FBC5FF47DE784FD0831C1FF2DE19C2F6ACD6D3A11752DFE8491` |
| `tests/unit/logger.test.ts` | `7DEE8709C341BA1F5AA3234DFDCE6F097F1AB4AAB2F3B091DBCA2DD594C0AE03` | `E84254B583B9D1C8B29C0AE4BF536CEC53B6FF85B1319A70B4E8286050677A65` |
| `scripts/check-secrets.mjs` | `6949CD8EAD2FDDC75FA0B2A30CA8C37450FDC001DFA5F9EAF5B0D8B017C45F66` | `064C5CFBFFEC1E3BA153F392F160012D7FEABA0E72CB98E66106F43162C95C57` |
| `.gitignore` | `809B0392221486A0C14A803C3585D7B9CC354CF0F8C9E15E8DC21B2F51022D7E` | `9F8F44753446BC291DC7BF3E48811F419A0864BF67E13F85B1E056AD20CB664C` |

### 2.2 新增文件

| 文件 | 说明 |
|---|---|
| `deliverables/JarvisAI-P1-T1.2.2-Report.md` | 本报告 |

### 2.3 核查但未修改

| 文件 | 当前 SHA256 | 说明 |
|---|---|---|
| `jest.config.js` | `D512813B37F29CC557B0BCCBB5534A6BF848754574AE96B84942B69CDC78CDC1` | 配置核查通过，未修改 |
| `package.json` | `03F59638EC934304A2F32BD1DEEE56BAB55A70F9211F855E6975982367DEB3B1` | 依赖与脚本未修改 |
| `package-lock.json` | `33EAEC77E76E27A45C1727C2560E7C6B1B0739ABFDB740BA69335A929E6E08A0` | 依赖锁定未修改 |
| `tsconfig.json` | `7597F4AF82DBA3096454ADD27B72418189F476F192617B7D4798481C9407A94F` | 路径映射未修改 |
| `src/types/jarvis-contracts.d.ts` | `0F6300EBC2D5C815CA87E0D2D01CC6650AEB594BA610825174F1101229655DD6` | 与 `docs/spec/contracts` 一致，未修改 |

### 2.4 未修改的约束

- 未修改 `docs/spec/**`、SQL、TypeScript 契约。
- 未修改 Expo SDK、React Native、React、expo-router 版本。
- 未安装新依赖。
- 未接入任何模型 API。
- 未产生付费调用。
- 未执行 Git commit。
- 未进入 T1.3。

---

## 3. 日志脱敏改进

### 3.1 `src/utils/redact.ts`

新增 `redactValue(value, seen)`，对结构化数据递归脱敏：

- 字符串：调用原有 `redact()`。
- 嵌套对象：逐字段递归。
- 数组：逐元素递归。
- 敏感字段名：直接替换为 `[REDACTED]`，不读取其值。
- 循环引用：返回 `[Circular]`，不抛错。
- `Error`：只保留 `name`、已脱敏的 `message` 和递归脱敏的 `cause`，不输出 `stack`。
- `Date`：返回 ISO 字符串。
- `Map` / `Set`：返回 `[Map]` / `[Set]`，不遍历内部数据。
- `RegExp`：返回 `[RegExp]`，不暴露正则源文本。
- `ArrayBuffer` / TypedArray：返回 `[Binary]`。
- 存取器抛错、对象访问抛错、JSON 序列化异常：返回 `[Unserializable]`，不回落原始值。

敏感字段至少覆盖：

```text
apiKey
api_key
authorization
accessToken
access_token
refreshToken
refresh_token
token
secret
clientSecret
password
credential
```

扩展识别：

- `providerApiKey`
- `customSecret`
- `authToken`
- `credentialValue`
- `passwordHash`
- `x-api-key`
- `client_secret`
- `idToken`
- `credentials`

不会误伤普通计数器：例如 `tokenCount` 保持原值。

### 3.2 字符串格式脱敏

保留并扩展：

- `sk-` 风格 Key → `sk-***`
- `Bearer` token → `Bearer ***`
- 32 位以上十六进制串 → `***`
- 字段赋值形式，例如 `api_key=...`、`password: ...`、`Authorization: ...` → `字段=[REDACTED]`
- 未加引号且带空格的敏感值会脱敏到行尾/分隔符，避免只截断第一个单词
- `Authorization: Bearer ***` 不会被二次改写成其它形式

### 3.3 `src/utils/logger.ts`

- 使用 `redactValue(meta)` 替代直接 `JSON.stringify(meta)`。
- 序列化前先递归脱敏；序列化失败返回 `[Unserializable]`，不输出原始对象。
- 字符串消息继续经过 `redact()` 与 300 字符截断。
- `Error` 对象不输出堆栈或原始 message 中的密钥。
- `__DEV__ === false` 时保持静默；新增测试验证。
- `src/` 与 `app/` 中没有其它直接调用 `console.*` 的文件（仅 `logger.ts` 注释中包含 `console.*` 字样）。

---

## 4. 新增/更新测试项目

测试总数由 T1.2 的 **14** 个增加到 **26** 个，新增 **12** 个。

### `tests/unit/redact.test.ts`

新增覆盖：

1. 字符串中的敏感字段赋值（`api_key=`、`password:`、`Authorization:`、`token:`）
2. 全部 12 个必需敏感字段名
3. 供应商自定义复合字段名（`providerApiKey`、`customSecret`、`authToken`、`credentialValue`）
4. 嵌套对象与数组
5. `RegExp` 源文本不泄漏
6. 循环引用
7. `Error` 对象
8. 抛错 getter / 序列化异常

### `tests/unit/logger.test.ts`

新增/强化覆盖：

1. 嵌套对象与数组中的敏感字段
2. 复合字段名（`providerApiKey`、`customSecret`）
3. 循环引用不抛错且不泄漏
4. `Error` 对象不泄漏 Key
5. 元数据读取抛错时输出 `[Unserializable]`
6. `__DEV__ === false` 时生产静默

测试使用 `test-*` / `example-*` 等明确占位值，扫描器已设置对应豁免规则。

---

## 5. 密钥扫描规则变化

### 5.1 `scripts/check-secrets.mjs`

在原有规则基础上增加：

| 风险类别 | 说明 |
|---|---|
| `OpenAI-style API key` | `sk-` 风格 Key |
| `Bearer token` | Bearer token |
| `Private key block` | PEM 私钥头 |
| `API key / secret assignment` | `apiKey`、`api_key`、`x-api-key`、`apiSecret`、`clientSecret` 等赋值 |
| `Access / refresh token assignment` | `accessToken`、`access_token`、`refreshToken`、`refresh_token`、`idToken` |
| `Authorization header` | `Authorization` 字段/头部 |
| `Password / credential assignment` | `password`、`passwd`、`pwd`、`credential`、`credentials` |
| `Generic secret / token assignment` | 通用 `secret` / `token` 赋值 |
| `Database URL with credentials` | 带用户名密码的 `postgres` / `mysql` / `mongodb` / `redis` / `amqp` / `mssql` 连接串 |

### 5.2 安全行为

- 只输出文件路径、行号、列号、风险类别。
- 不输出匹配到的真实值。
- 不自动修改或删除文件。
- 排除 `.git`、`node_modules`、构建缓存和二进制文件。
- 移除旧的 `check-secrets:ignore` 整行跳过逻辑；普通注释不能绕过扫描。
- 扫描结果按路径、行号、列号排序，可复现。

### 5.3 豁免与误报说明

为避免测试与规格文档误报，以下明确占位符豁免：

- `sk-***`（`sk-…` 测试前缀：test / example / placeholder / dummy / fake）
- `Bearer ***`、`Bearer test-*`、`Bearer example-*` 等
- `Basic ***`、`Basic test-*` 等
- 值前缀：`test-`、`example-`、`placeholder-`、`dummy-`、`fake-`
- `***`、`[REDACTED]`、`[Unserializable]`
- 文档占位：`<key>` 一类尖括号占位、`${...}` 模板表达式、`...`
- 类型声明：`string`、`number`、`boolean`、`unknown`、`any` 等
- 类型名：以 `Credentials` / `Config` / `Secret` / `Token` / `Key` 结尾的 PascalCase
- 代码表达式：`process.env.*`、`import.meta.env.*`、`this.*`
- 纯非 ASCII 文档说明（不包含 ASCII 字母数字）
- 数据库连接串仅豁免 `test-user:test-password@localhost/127.0.0.1/example.com`

这些规则可能带来误报或漏报：

- 如果自定义供应商把 Key 放在完全不含 `key` / `token` / `secret` / `password` / `credential` / `authorization` 的字段名中，字段名规则不会命中；需要命名规范或人工审查兜底。
- 如果真实密钥包含尖括号、模板表达式或 `test-` 前缀，会被当作占位符豁免；这是明确的测试/文档约定，不应在生产数据中使用这些前缀。
- 扫描器是文本启发式工具，不是 AST 分析器；它不能替代人工安全审查。

### 5.4 扫描验证

| 场景 | 结果 |
|---|---|
| 项目全量扫描（含本报告） | 73 个文件，8 个跳过，**PASS** |
| 正面样本（11 类敏感信息） | 11 个 findings，退出码 1，**0 个真实值泄漏** |
| 反面样本（测试占位符/类型声明/文档占位） | **PASS**，退出码 0 |

---

## 6. Jest 配置核查

| 检查项 | 结果 |
|---|---|
| `jest.config.js` 存在 | 是 |
| 预设 | `preset: 'jest-expo'` |
| `@/` 路径映射 | `'^@/(.*)$': '<rootDir>/src/$1'` |
| 测试忽略 | `node_modules`、`tools`、`docs`、`deliverables`、`scripts` |
| React Native 测试环境 | `jest-expo` 默认环境正常 |
| `@testing-library/react-native` | `14.1.0`，内置 matchers；旧 `extend-expect` 路径已移除 |
| `package.json` 测试脚本 | `jest --runInBand` |
| Jest 主版本 | `30.5.2`，未更换 |
| `tsconfig.json` | 包含 `**/*.ts`、`**/*.tsx`；`@/*` 指向 `src/*` |
| `npm test` | 5 suites / 26 tests 通过 |

### 干净安装检查

`npm ci --dry-run` 仍然失败，原因与 T1.2 相同：npmmirror 缺少：

- `@noxcturnal/noxcturnal-win32-x64-msvc@0.1.12`
- `@noxcturnal/noxcturnal-linux-arm64-gnu@0.1.12`

这是 npm 镜像的可选原生包缺口，不是 Jest 配置问题。当前未切换 npm 源，未用 `--force` 或降低规则绕过。Jest 在当前 `npm install` 环境下已真实运行通过。

---

## 7. 全量测试结果

| 检查 | 命令 | 结果 |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **0 error**，退出码 0 |
| Jest | `npx jest --runInBand` | **5 suites / 26 tests passed** |
| npm script | `npm test` | **5 suites / 26 tests passed** |
| 密钥扫描（项目） | `node scripts/check-secrets.mjs` | **PASS**，73 files scanned / 8 skipped |
| 密钥扫描（正面样本） | `node scripts/check-secrets.mjs <temp>` | 11 findings，退出码 1，0 泄漏 |
| 密钥扫描（反面样本） | `node scripts/check-secrets.mjs <temp>` | **PASS**，退出码 0 |
| Expo Doctor | `npx expo-doctor` | **20/20 checks passed** |
| 干净安装 | `npm ci --dry-run` | **失败**：npmmirror 缺可选原生包（T1.2 遗留） |

未执行：

- `npx expo start --clear`
- iPhone 真机验收
- `npm run lint`（ESLint 未安装）
- Git commit

---

## 8. Git 情况

| 项目 | 结果 |
|---|---|
| 当前分支 | `main` |
| 首次提交 | 未执行 |
| 工作区 | 所有文件仍为 untracked；无 commit |
| 原有文件删除 | 无 |
| 非预期修改 | 无 |
| `README.md` | 未修改 |
| `docs/spec/**` | 未修改 |
| SQL / TypeScript 契约 | 未修改 |
| `package.json` / `package-lock.json` | 未修改 |
| Expo / React Native 版本 | 未修改 |

本次整改只修改了第 2.1 节的 6 个文件，并新增本报告。

---

## 9. 未解决问题与风险

| 编号 | 问题 | 影响 | 状态 |
|---|---|---|---|
| R1 | `npm ci` 受 npmmirror 缺少 noxcturnal 可选原生包影响 | 无法完成 clean install 验证 | T1.2 遗留，未解决；未切换源 |
| R2 | `npm audit` 在 npmmirror 不可用 | 无法给出漏洞审计 | T1.2 遗留；未切换源 |
| R3 | 未执行 `expo start` / 真机验收 | 未验证 Metro 打包与真机 UI | T1.2.2 范围外，未执行 |
| R4 | 扫描器是文本启发式 | 自定义字段名/非标准 Key 格式可能漏报 | 已在报告中说明；需命名规范与人工审查兜底 |
| R5 | 扫描器占位符豁免可被滥用 | 真实密钥若使用 `test-` 前缀可能被豁免 | 明确约定仅用于测试/文档；生产 Key 不得使用这些前缀 |
| R6 | `redact` 对字段名较宽泛 | 可能过度脱敏 `tokenCount` 之外的含 token/secret 字段 | 优先安全；已避免误伤 `tokenCount` |
| R7 | 未提交 Git | 无版本基线 | 按指令禁止，等待审核 |

---

## 10. 阶段结论

**P1-T1.2.2：整改完成。**

本次审核发现的 P0 日志脱敏、P1 密钥扫描、Jest 配置核查、P2 Git 忽略规则均已处理，安全测试真实执行并通过：

- TypeScript：0 error
- Jest：26/26 通过
- 密钥扫描：项目 PASS；正面样本 11 findings 且 0 泄漏；反面样本 PASS
- Expo Doctor：20/20

**建议：在用户与 ChatGPT 审核本报告、并确认 T1.2 的 npm 镜像遗留问题后，进入 T1.3。** 本次整改未发现新的阻断项；未执行真机验收、未提交 Git、未进入 T1.3。
