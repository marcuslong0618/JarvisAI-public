# JME-6 LAN 测试启动脚本 RemoteAddress 比较缺陷修复报告

日期：2026-11-11
范围：`jme/scripts/`（PowerShell 启动脚本层）
状态：修复完成，离线测试全部通过；真实 Windows 防火墙验收待执行

---

## 1. 修改文件

| 文件 | 状态 | 内容 |
| --- | --- | --- |
| `jme/scripts/start_lan_test.ps1` | 修改 | 新增 `Convert-IPv4SubnetToCidr` / `Test-SubnetMatches` / `Write-VerificationFailure`；`Invoke-FailedCleanup` 增加证据记录；RemoteAddress 自检改为语义化网段比较 |
| `jme/scripts/stop.ps1` | 修改 | 新增 `param([int]$Port = 0)`，显式端口优先于 `$env:JME_PORT`；解析出的端口改用 `$listenPort` |
| `jme/scripts/stop_lan_test.ps1` | 修改 | 调用 `stop.ps1` 时显式传 `-Port $Port` |
| `jme/scripts/test_lan_subnet_comparison.ps1` | 新增 | 离线单元测试：网段规范化与比较（69 项断言） |
| `jme/scripts/test_lan_script_safety.ps1` | 修改 | 新增 RemoteAddress 通过/失败路径、证据输出、`-Port` 透传测试；`Invoke-ChildScript` 支持 `-ArgumentList` |

未改动：JME 核心业务逻辑、`app/`、数据库、Token、Qdrant、日志、防火墙规则、Codex 沙箱规则。

---

## 2. 根因

`start_lan_test.ps1` 以 CIDR（如 `192.168.1.0/24`）创建防火墙规则，随后用
`Get-NetFirewallAddressFilter` 回读 `RemoteAddress` 并做**字符串相等比较**。

Windows 防火墙 CIM 提供者会把 IPv4 CIDR 规范化为**点分掩码**形式：

- 输入：`192.168.1.0/24`
- 回读：`192.168.1.0/255.255.255.0`

字符串比较不相等 → 命中 `Invoke-FailedCleanup` → 删除规则、删除状态文件、
`Stop-Process -Force` 终止正常运行的 Uvicorn。

**佐证（本机实测）**：Codex 沙箱规则创建日志（`<HOME>\.codex\.sandbox\sandbox-c80191fe6d3e5f45.log`）记录
`RemoteAddresses=127.0.0.0/8,::/127`，而同一规则经 `Get-NetFirewallAddressFilter` 回读为
`127.0.0.0/255.0.0.0,::/127`。输入 `/8`，回读 `/255.0.0.0`。

---

## 3. 修复方案

### 3.1 语义化网段比较

- `Convert-IPv4SubnetToCidr`：把 `a.b.c.d/24` 与 `a.b.c.d/255.255.255.0` 都规范化为
  `network/prefix`。逐字节 AND 计算网络地址，**不使用 32 位位移**。
- `Test-SubnetMatches`：期望值与实际值都规范化后比较；实际值必须恰好是**一个**地址条目。

### 3.2 fail-closed

以下输入一律返回 `$null` / `$false`，绝不放宽：

- 非 IPv4（`::/0`、`fe80::/64`）
- 别名（`Any`、`Internet`、`LocalSubnet`）
- 网段范围（`192.168.1.0-192.168.1.255`）
- 多值（`192.168.1.0/24,10.0.0.0/8`）
- 非法前缀（`/33`、`/-1`、`/+24`、`/abc`）
- 非连续掩码（`/255.255.255.1`、`/255.0.255.0`、`/128.0.0.1`）
- 空值、空白、缺掩码、超范围地址（`999.1.1.1/24`）

### 3.3 Windows PowerShell 5.1 兼容性

- **查表代替位移**：`255 -shl n` 在 5.1 中是 Int32，`n>=1` 时超出 `[byte]` 范围，
  `[byte]510` 直接抛异常（本机实测：`255 -shl 1 = 510 (Int32)`，`[byte]510` 报错）。
  掩码八位组用 `@(0,128,192,224,240,248,252,254,255)` 查表，前缀用 hashtable 查表。
- **逐字节 AND**：`[int]$a -band [int]$b` 后转 `[byte]`，全程 0..255，无溢出路径。
- **变量名大小写**：PowerShell 变量名大小写不敏感。`stop.ps1` 中 `$port` 与参数
  `$Port` 是同一个变量，原写法会用 `8777` 覆盖参数。已改名为 `$listenPort`。
- 所有函数不依赖脚本级变量（查找表在函数内部定义），可被 AST 解析后独立测试。

### 3.4 失败证据记录

`Write-VerificationFailure` 在清理前打印：失败原因、`Subnet` 原始值与类型、
`verifiedAddress` 原始值与类型/条目数、`createdName` 与类型、`verifiedRule` 的
Name/DisplayName/Profile/Direction/Action/Enabled、服务 PID 与 HasExited。
**不记录 Token、API Key 或任何秘密。**

### 3.5 端口透传

`stop_lan_test.ps1` → `stop.ps1 -Port $Port`；`stop.ps1` 显式 `-Port` 优先于
`$env:JME_PORT`，避免停错端口。

---

## 4. 测试结果（均为离线模拟，不涉及真实防火墙）

| 测试 | 命令 | 结果 |
| --- | --- | --- |
| 网段规范化与比较 | `powershell -File scripts\test_lan_subnet_comparison.ps1` | 69 PASS / 0 FAIL |
| 脚本安全路径 + RemoteAddress 端到端（mock 子进程） | `powershell -File scripts\test_lan_script_safety.ps1` | 全部 PASS |
| LAN IP 探测 | `powershell -File scripts\test_lan_ip_detection.ps1` | 全部 PASS |
| 脚本语法解析 | `[Parser]::ParseFile` | 5 个脚本全部 parse OK |
| JME 回归 | `.\.venv\Scripts\python.exe -m pytest -q` | 全部通过（exit 0） |

`test_lan_script_safety.ps1` 覆盖的新增断言：

- 请求 CIDR、防火墙回读点分掩码 → 通过自检，打印成功行（`listening on 0.0.0.0:8777`）
- 请求 CIDR、回读同 CIDR → 通过
- 回读其它网段 → 打印证据块、无成功行、退出码非 0
- 回读 `Any` → fail-closed，证据块标记 `<unverifiable>`
- `stop.ps1` 的 `-Port` 优先于 `JME_PORT`
- `stop_lan_test.ps1` 把自身 `-Port` 透传给 `stop.ps1`，并清理规则与状态文件

---

## 5. 未解决问题

1. **真实 Windows 防火墙验收尚未执行**：本轮按约束未创建/删除任何真实规则、未启动 JME 服务。`-Subnet` 路径在真实防火墙上的行为需在下一轮以管理员身份验证。
2. **Codex 沙箱残留规则仍在本机**：`codex_sandbox_offline_block_inbound`（Profile=Any、Action=Block、非回环入站全阻断）等 4 条规则仍然启用。即使 JME 服务正常，iPhone 的局域网入站请求也会被它们拦截。这些规则不属于本项目，本轮未处理，需单独决定是否清理。
3. **`Get-NetFirewallAddressFilter` 返回范围形式**（如 `0.0.0.0-126.255.255.255`）时，本实现 fail-closed。若将来需要支持范围，需另做范围包含性验证，不要把范围当作单个 CIDR 接受。
4. **非管理员运行 `stop_lan_test.ps1`** 时规则删除会失败（脚本已告警并继续停止服务），需管理员重跑才能清规则。

---

## 6. 下一次真实 LAN 验收

以**管理员身份**打开 PowerShell，在 `D:\JarvisAI\jme` 下执行：

```powershell
$env:JME_LAN_TEST = '1'
powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1 -Subnet 192.168.1.0/24
```

预期输出（修复后）：

```text
[JME] LAN IP: 192.168.1.123 (WLAN, via Get-NetConnectionProfile)
[JME] Firewall rule 'JME-LAN-TEST-8777' created (Private profile, TCP 8777, RemoteAddress 192.168.1.0/24)
[JME] Service PID <pid> listening on 0.0.0.0:8777
[JME] LAN URL (no token in the address): http://192.168.1.123:8777/api-test
[JME] Type the API token into the page. It stays in page memory only.
[JME] Stop with scripts\stop_lan_test.ps1 (removes the rule and restores loopback).
```

若仍失败，预期会打印 `[JME][VERIFY]` 证据块（含原始值、类型、规范化结果与具体原因），
此时请保留该输出供审查；进程会被清理逻辑终止，属预期 fail-closed 行为。

验收检查项：

```powershell
Get-NetTCPConnection -LocalPort 8777 -State Listen          # LocalAddress=0.0.0.0，OwningProcess=PID
Get-NetFirewallRule -DisplayName 'JME-LAN-TEST-8777' | Get-NetFirewallAddressFilter
Test-NetConnection 192.168.1.123 -Port 8777                 # TcpTestSucceeded=True（从 iPhone 侧）
```

iPhone Safari 打开 `http://192.168.1.123:8777/api-test`，输入 `data\.jme_token` 内容，
点「验证 Token」应显示成功。

收尾：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1 -Port 8777
```

预期：规则被删除、状态文件被清除、监听进程被停止、服务回到回环模式。

---

## 7. 模拟测试与真实验收的区分

| 项目 | 本轮状态 |
| --- | --- |
| 网段规范化/比较单元测试 | 已完成（离线，模拟输入） |
| 脚本失败路径与清理逻辑 | 已完成（子进程 + mock cmdlet，不触碰真实防火墙） |
| 真实防火墙规则创建/回读 | **未执行**，待下一轮管理员验收 |
| 真实 JME 服务 + iPhone 真机 | **未执行** |
| Codex 沙箱规则处理 | **未执行** |
