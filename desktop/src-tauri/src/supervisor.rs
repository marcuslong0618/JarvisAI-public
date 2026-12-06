//! 内置 Python 核心（JME + 配对 + Agent Bridge）的生命周期管理。
//!
//! 这个模块只做四件事，每一件都对应一次真实事故：
//!
//! 1. **拉起前先确认能拉起。** 打包版找同目录的 `jarvis-daemon`，开发版找
//!    `desktop/daemon` + 它的 `.venv`。找不到就带着可读的原因失败，而不是静默
//!    启动一个空窗口让用户对着白屏猜。
//! 2. **子进程放进独立进程组。** uvicorn 会派生子进程（worker、被 Agent 拉起的
//!    CLI）。不建组时 `kill` 只杀掉父进程，留下的孤儿继续占着 7890 端口 ——
//!    下一次启动就会因端口占用失败，而用户看到的只是「打不开」。
//! 3. **退出码只认 `wait()`。** 这是任务书 PB-1 的同一条规则：绝不解析 stdout
//!    文本推断成败。这里额外把它记进日志，是排查启动失败的唯一可靠线索。
//! 4. **就绪探测是真的 HTTP 请求。** 端口能连上不代表路由已注册；uvicorn 绑定
//!    完成后才会 accept，但一个只做 TCP 连接的探测无法区分「端口被别的程序占
//!    了」和「我们的核心起来了」。所以发一个最小 `GET /api/v1/health`。
//!
//! 故意不引入任何 HTTP / 进程管理 crate：签名的安装包里每多一个依赖，就多一份
//! 需要审的代码。上面的需求用 `std` 就能完整表达。

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::logs::LogSink;

/// 就绪探测的默认预算。uvicorn 冷启动 + 首次读配置在本机约 1~2 秒；
/// 20 秒足够慢机器，又不会让用户以为程序卡死。
pub const DEFAULT_READY_TIMEOUT: Duration = Duration::from_secs(20);

/// 单次探测的连接与读取超时。
const PROBE_TIMEOUT: Duration = Duration::from_millis(800);

/// 文档与脚本里到处写着 7890，这里只写一次。
pub const DEFAULT_PORT: u16 = 7890;

#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
/// 双击启动的 GUI 程序不应该弹出一个黑色控制台窗口。
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("找不到内置核心：{0}")]
    NotFound(String),
    #[error("启动内置核心失败：{0}")]
    Spawn(#[from] std::io::Error),
}

/// 一次启动所需的一切。由 [`resolve_spec`] 从磁盘与环境中推导出来。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoreSpec {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub workdir: PathBuf,
    pub port: u16,
    /// 额外环境变量（端口、不缓冲等）。父子必须用同一组值，否则窗口会连到
    /// 一个核心没监听的端口上。
    pub env: Vec<(String, String)>,
}

/// 从环境推导启动参数。
///
/// 顺序：显式指定（`JARVIS_DESKTOP_DAEMON_DIR`）> 打包布局（exe 同目录）>
/// 开发布局（`src-tauri/../daemon`）。显式指定优先，测试与排障才有确定性入口。
pub fn resolve_spec() -> Result<CoreSpec, CoreError> {
    let port = port_from_env();
    let mut env: Vec<(String, String)> = vec![("JARVIS_DESKTOP_PORT".into(), port.to_string())];
    if std::env::var_os("JARVIS_DESKTOP_ALLOW_LAN").is_none() {
        env.push(("JARVIS_DESKTOP_ALLOW_LAN".into(), "1".into()));
    }
    #[cfg(unix)]
    if let Some(path) = enriched_unix_path() {
        env.push(("PATH".into(), path));
    }

    // 1. 打包版：PyInstaller 产出的单文件可执行，与主程序同目录。
    if let Some(program) = bundled_sidecar() {
        let workdir = program
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        return Ok(CoreSpec {
            program,
            args: Vec::new(),
            workdir,
            port,
            env,
        });
    }

    // 2. 源码版 / macOS .app 内置资源版：python -m app
    let daemon_dir = daemon_dir()?;
    let program = python_for(&daemon_dir);
    if let Some(site_packages) = daemon_dir.parent().map(|parent| parent.join("site-packages")) {
        if site_packages.is_dir() {
            let mut paths = vec![site_packages];
            if let Some(existing) = std::env::var_os("PYTHONPATH") {
                paths.extend(std::env::split_paths(&existing));
            }
            if let Ok(joined) = std::env::join_paths(paths) {
                env.push(("PYTHONPATH".into(), joined.to_string_lossy().into_owned()));
            }
        }
    }
    // 不缓冲：否则打包版没有控制台时，日志会卡在 Python 的块缓冲里，
    // 启动失败时窗口里一个字都看不到。
    if !env.iter().any(|(key, _)| key == "PYTHONUNBUFFERED") {
        env.push(("PYTHONUNBUFFERED".into(), "1".into()));
    }
    // Windows 控制台/管道默认是 GBK 代码页：不强制 UTF-8，中文日志与路径会乱码，
    // 严重时直接抛 UnicodeEncodeError 让核心崩在启动阶段。
    for (key, value) in utf8_env() {
        if !env.iter().any(|(existing, _)| existing == key) {
            env.push((key.into(), value.into()));
        }
    }
    let (program, mut interpreter_args) = resolve_python(&daemon_dir, program);
    interpreter_args.extend(["-m".into(), "app".into()]);
    Ok(CoreSpec {
        program,
        args: interpreter_args,
        workdir: daemon_dir,
        port,
        env,
    })
}

/// 子进程必须使用 UTF-8 的环境变量。所有平台都无害，Windows 上是必需的。
fn utf8_env() -> [(&'static str, &'static str); 2] {
    [("PYTHONUTF8", "1"), ("PYTHONIOENCODING", "utf-8")]
}

fn port_from_env() -> u16 {
    std::env::var("JARVIS_DESKTOP_PORT")
        .ok()
        .and_then(|raw| raw.trim().parse::<u16>().ok())
        .filter(|port| *port >= 1024)
        .unwrap_or(DEFAULT_PORT)
}

#[cfg(unix)]
fn enriched_unix_path() -> Option<String> {
    let mut entries: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|raw| std::env::split_paths(&raw).collect())
        .unwrap_or_default();
    let mut extras: Vec<PathBuf> = vec![
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
    ];
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        extras.push(home.join(".opencode").join("bin"));
        extras.push(home.join(".local").join("bin"));
        extras.push(home.join(".cargo").join("bin"));
    }
    for dir in extras {
        if !entries.contains(&dir) {
            entries.push(dir);
        }
    }
    std::env::join_paths(entries)
        .ok()
        .map(|joined| joined.to_string_lossy().into_owned())
}

fn exe_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(Path::to_path_buf))
}

fn bundled_sidecar() -> Option<PathBuf> {
    let dir = exe_dir()?;
    for name in ["jarvis-daemon", "jarvis-daemon.exe"] {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn daemon_dir() -> Result<PathBuf, CoreError> {
    if let Ok(raw) = std::env::var("JARVIS_DESKTOP_DAEMON_DIR") {
        let candidate = PathBuf::from(raw);
        if candidate.join("app").join("__main__.py").is_file() {
            return Ok(candidate);
        }
        return Err(CoreError::NotFound(format!(
            "JARVIS_DESKTOP_DAEMON_DIR={} 下没有 app/__main__.py",
            candidate.display()
        )));
    }

    if let Some(dir) = exe_dir() {
        for bundled in bundled_daemon_candidates(&dir) {
            if bundled.join("app").join("__main__.py").is_file() {
                return Ok(bundled);
            }
        }
    }

    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(dir) = exe_dir() {
        roots.push(dir.clone());
        // target/debug → 回退若干层仍然能命中仓库布局。
        roots.push(dir.join(".."));
        roots.push(dir.join("..").join(".."));
        roots.push(dir.join("..").join("..").join(".."));
    }
    for root in roots {
        for relative in ["daemon", "../daemon", "../../daemon", "../../../daemon"] {
            let candidate = root.join(relative);
            if candidate.join("app").join("__main__.py").is_file() {
                return Ok(dot_normalize(&candidate));
            }
        }
    }
    Err(CoreError::NotFound(
        "既没有打包的 jarvis-daemon，也没有找到 desktop/daemon".into(),
    ))
}

/// 打包态下 `daemon/` 可能出现的位置，按优先级排列。
///
/// - macOS `.app`：`Contents/MacOS/<exe>` → `../Resources/daemon`；
/// - Windows NSIS：资源装在安装目录里，与 `jarvis-desktop.exe` 同级
///   （`daemon`），部分打包配置会多一层 `resources`。
///
/// 单独抽成纯函数：它不碰文件系统，所以可以在任何平台上断言布局约定。
fn bundled_daemon_candidates(exe_dir: &Path) -> Vec<PathBuf> {
    vec![
        dot_normalize(&exe_dir.join("..").join("Resources").join("daemon")),
        exe_dir.join("daemon"),
        exe_dir.join("resources").join("daemon"),
        exe_dir.join("Resources").join("daemon"),
    ]
}

/// 逐段消掉 `..`，不碰文件系统。`canonicalize` 在 Windows 上会加 `\\?\` 前缀，
/// 那个前缀传到 Python 的 `sys.path` 里会出问题。
fn dot_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// 在 `PATH` 里找可执行文件。只在 Windows 的 Python 探测里用到，但逻辑本身与平台
/// 无关，所以不加 `cfg`，也方便在任何平台上单测。
#[cfg_attr(not(windows), allow(dead_code))]
fn find_on_path(names: &[&str], skip: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    let raw = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&raw) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() && !skip(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Microsoft Store 的 `python.exe` 只是个指向商店的占位符（在 `WindowsApps` 下），
/// 真去执行会弹出商店页面而不是跑 Python。
#[cfg_attr(not(windows), allow(dead_code))]
fn is_windows_store_stub(path: &Path) -> bool {
    path.to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase()
        .contains("/microsoft/windowsapps/")
}

/// 在 [`python_for`] 的结果之上补 Windows 的最后一道兜底：没有 venv、`PATH` 里也
/// 没有真 `python.exe` 时，改用 Python Launcher（`py -3`）。其余平台原样返回。
fn resolve_python(_daemon_dir: &Path, program: PathBuf) -> (PathBuf, Vec<String>) {
    #[cfg(windows)]
    {
        // 只有「交给 PATH 的裸 `python`」才需要兜底；显式路径（环境变量 / 内置 / venv）
        // 都已经是确定的文件。
        if program == Path::new("python") {
            if let Some(found) = find_on_path(&["python.exe"], is_windows_store_stub) {
                return (found, Vec::new());
            }
            if let Some(launcher) = find_on_path(&["py.exe"], |_| false) {
                return (launcher, vec!["-3".into()]);
            }
        }
    }
    (program, Vec::new())
}

/// Python 解释器的查找顺序（Windows 与规范 §3.2 一致）：
///
/// 1. `JARVIS_DESKTOP_PYTHON`；
/// 2. 应用内置的便携 Python（`<resources>/python/python.exe`，与 `daemon` 同级）；
/// 3. 开发态 `daemon/.venv`；
/// 4. 系统 `python` / `py -3`（见 [`resolve_python`]）。
fn python_for(daemon_dir: &Path) -> PathBuf {
    if let Ok(raw) = std::env::var("JARVIS_DESKTOP_PYTHON") {
        let candidate = PathBuf::from(raw);
        if candidate.is_file() {
            return candidate;
        }
    }
    #[cfg(windows)]
    if let Some(embedded) = daemon_dir
        .parent()
        .map(|parent| parent.join("python").join("python.exe"))
    {
        if embedded.is_file() {
            return embedded;
        }
    }
    #[cfg(windows)]
    let venv = daemon_dir.join(".venv").join("Scripts").join("python.exe");
    #[cfg(not(windows))]
    let venv = daemon_dir.join(".venv").join("bin").join("python");
    if venv.is_file() {
        return venv;
    }
    #[cfg(target_os = "macos")]
    {
        let sys_py = PathBuf::from("/usr/bin/python3");
        if sys_py.is_file() {
            return sys_py;
        }
    }
    // 没有 venv 时交给 PATH。找不找得到由 spawn 的错误来报告，那里能给出更具体
    // 的信息（错误码 2 = 找不到可执行文件）。
    PathBuf::from(if cfg!(windows) { "python" } else { "python3" })
}

/// 核心进程的句柄与退出码。
pub struct CoreProcess {
    child: Child,
    pub spec: CoreSpec,
    /// 真实的操作系统退出码。`None` 表示还没退出。
    pub exit_code: Option<i32>,
}

impl CoreProcess {
    pub fn spawn(spec: CoreSpec) -> Result<Self, CoreError> {
        let mut command = Command::new(&spec.program);
        command
            .args(&spec.args)
            .current_dir(&spec.workdir)
            .stdin(Stdio::null())
            // 日志进管道由父进程读走（见 `logs.rs`），这样打包版没有控制台也有输出。
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (key, value) in &spec.env {
            command.env(key, value);
        }

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // 新进程组 = 独立 pgid = 退出时能一次带走整棵进程树。
            command.process_group(0);
        }

        let child = command.spawn()?;
        Ok(Self {
            child,
            spec,
            exit_code: None,
        })
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    /// 取走两条输出管道交给日志线程。
    ///
    /// 只能调一次：`ChildStdout` / `ChildStderr` 是独占的。拿走后子进程的写端仍在，
    /// 所以日志转发能一直读到 EOF。
    pub fn take_pipes(&mut self) -> (Option<ChildStdout>, Option<ChildStderr>) {
        (self.child.stdout.take(), self.child.stderr.take())
    }

    /// 非阻塞地收一次尸。返回 `Some(code)` 表示进程刚退出。
    pub fn poll_exit(&mut self) -> Option<i32> {
        match self.child.try_wait() {
            Ok(Some(status)) => {
                let code = status.code().unwrap_or(-1);
                self.exit_code = Some(code);
                Some(code)
            }
            Ok(None) => None,
            Err(_) => None,
        }
    }

    /// 终止整棵进程树，并等待父进程真正退出。
    ///
    /// 顺序很重要：先 SIGTERM 让 uvicorn 关掉监听 socket 并等待进行中的请求，
    /// 超时后再 SIGKILL。直接强杀会留下一个「端口还在 TIME_WAIT、Agent 子进程
    /// 变成孤儿」的现场。
    pub fn terminate(&mut self) {
        #[cfg(windows)]
        {
            // `taskkill /T` 按父子关系杀整棵树：Windows 没有进程组信号，
            // 这是唯一可靠的等价物。
            let _ = Command::new("taskkill")
                .args(["/PID", &self.child.id().to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        #[cfg(unix)]
        {
            // 负数进程组号必须放在 `--` 之后：否则部分 kill 实现会把它当成信号选项。
            let pgid = format!("-{}", self.child.id());
            let _ = Command::new("kill")
                .args(["-TERM", "--", &pgid])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            if !self.wait_within(Duration::from_millis(1500)) {
                let _ = Command::new("kill")
                    .args(["-KILL", "--", &pgid])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
            }
        }

        // 无论上面走了哪条路，都要真正 wait：不回收的子进程会变成僵尸，
        // 而退出码是我们唯一能写进日志的可靠证据。
        if let Ok(status) = self.child.wait() {
            self.exit_code = Some(status.code().unwrap_or(-1));
        }
    }

    #[cfg(unix)]
    fn wait_within(&mut self, budget: Duration) -> bool {
        let deadline = Instant::now() + budget;
        while Instant::now() < deadline {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }
}

/// 进程所有权放在 `Mutex` 里：Tauri 的命令与托盘回调都在别的线程上。
///
/// 不派生 `Default`：端口默认必须是文档里的 7890，而不是 `u16::default()` 的 0。
pub struct CoreState {
    inner: Mutex<Option<CoreProcess>>,
    /// 「暂停服务」的用户意图。暂停后不自动重启，直到用户恢复。
    paused: Mutex<bool>,
    /// 当前核心监听的端口。与子进程分开存：进程退出后界面仍然需要知道
    /// 「它本该在哪个端口上」才能给出有用的提示。
    port: Mutex<u16>,
    /// 最近一次观察到的真实退出码。
    exit_code: Mutex<Option<i32>>,
    /// 日志文件。核心不在时也要能写（比如「关不掉」的记录）。
    sink: Mutex<Option<LogSink>>,
}

impl Default for CoreState {
    fn default() -> Self {
        Self::new()
    }
}

impl CoreState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
            paused: Mutex::new(false),
            port: Mutex::new(port_from_env()),
            exit_code: Mutex::new(None),
            sink: Mutex::new(None),
        }
    }

    pub fn is_paused(&self) -> bool {
        *self.paused.lock().unwrap_or_else(|error| error.into_inner())
    }

    pub fn set_paused(&self, value: bool) {
        *self.paused.lock().unwrap_or_else(|error| error.into_inner()) = value;
    }

    pub fn pid(&self) -> Option<u32> {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .as_ref()
            .map(CoreProcess::pid)
    }

    pub fn port(&self) -> u16 {
        *self.port.lock().unwrap_or_else(|error| error.into_inner())
    }

    pub fn last_exit_code(&self) -> Option<i32> {
        *self
            .exit_code
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    pub fn set_sink(&self, sink: LogSink) {
        *self.sink.lock().unwrap_or_else(|error| error.into_inner()) = Some(sink);
    }

    pub fn sink(&self) -> Option<LogSink> {
        self.sink
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    pub fn log_path(&self) -> Option<PathBuf> {
        self.sink().map(|sink| sink.path().to_path_buf())
    }

    /// 收一次尸，返回刚检测到的退出码。用于托盘里的「核心已退出」提示。
    pub fn poll_exit(&self) -> Option<i32> {
        let mut guard = self.inner.lock().unwrap_or_else(|error| error.into_inner());
        let process = guard.as_mut()?;
        let code = process.poll_exit();
        if let Some(code) = code {
            *self
                .exit_code
                .lock()
                .unwrap_or_else(|error| error.into_inner()) = Some(code);
            *guard = None;
        }
        code
    }

    pub fn install(&self, process: CoreProcess) {
        *self.port.lock().unwrap_or_else(|error| error.into_inner()) = process.spec.port;
        let exiting = {
            let mut guard = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            guard.replace(process)
        };
        // 理论上不会有两个核心同时活着（端口只有一个），但如果真出现，先杀旧的，
        // 否则它的子进程会一直占着端口。
        if let Some(mut previous) = exiting {
            previous.terminate();
        }
    }

    pub fn shutdown(&self) -> Option<i32> {
        let process = {
            let mut guard = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            guard.take()
        };
        process.map(|mut process| {
            process.terminate();
            let code = process.exit_code.unwrap_or(-1);
            *self
                .exit_code
                .lock()
                .unwrap_or_else(|error| error.into_inner()) = Some(code);
            code
        })
    }
}

/// 从环境推导启动参数并直接启动。命令层用这个，避免每处都写一遍读配置的代码。
pub fn spawn_default() -> Result<CoreProcess, String> {
    let spec = resolve_spec().map_err(|error| error.to_string())?;
    CoreProcess::spawn(spec).map_err(|error| error.to_string())
}

/// 发一个最小的 `GET /api/v1/health`，判断核心是否真的在服务。
///
/// 手写 HTTP 而不用客户端库：请求是固定的，响应只需要看状态行。这也避免了在
/// 安装包里再塞一个 TLS 栈。
pub fn probe_health(port: u16) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, PROBE_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));
    let request = format!(
        "GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut buffer = [0u8; 512];
    let Ok(read) = stream.read(&mut buffer) else {
        return false;
    };
    parse_status_line(&buffer[..read]) == Some(200)
}

/// 从响应首行取状态码。单独抽出来是因为这段解析是探测的核心，值得有单独测试
/// （`parse_status_line` 不碰网络）。
pub fn parse_status_line(head: &[u8]) -> Option<u16> {
    let text = std::str::from_utf8(head).ok()?;
    let line = text.lines().next()?;
    let mut parts = line.split_whitespace();
    let version = parts.next()?;
    if !version.starts_with("HTTP/") {
        return None;
    }
    parts.next()?.parse::<u16>().ok()
}

/// `/api/v1/health` 返回的实时摘要，用于托盘菜单动态展示。
#[derive(Debug, Clone, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct HealthSummary {
    pub paired_devices: u64,
    pub today_cost_cny: f64,
    pub active_runs_count: u64,
    pub morning_briefing_enabled: bool,
}

pub fn parse_health_summary_json(raw: &str) -> Option<HealthSummary> {
    serde_json::from_str::<HealthSummary>(raw.trim()).ok()
}

/// 读取 `/api/v1/health` 的 JSON 摘要（复用零客户端库的 TcpStream 探测）。
pub fn fetch_health_summary(port: u16) -> Option<HealthSummary> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&address, PROBE_TIMEOUT).ok()?;
    let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));
    let request = format!(
        "GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).ok()?;

    let mut raw = Vec::with_capacity(2048);
    let mut chunk = [0u8; 1024];
    while raw.len() < 16_384 {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }
    let text = std::str::from_utf8(&raw).ok()?;
    let (head, body) = text.split_once("\r\n\r\n")?;
    if parse_status_line(head.as_bytes()) != Some(200) {
        return None;
    }
    parse_health_summary_json(body)
}

/// 轮询到就绪或超时。
pub fn wait_until_ready(port: u16, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if probe_health(port) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    probe_health(port)
}

/// 控制台地址。核心把构建好的前端挂在 `/`，所以这里不带路径。
pub fn console_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_healthy_status_line() {
        assert_eq!(
            parse_status_line(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n"),
            Some(200)
        );
    }

    #[test]
    fn parses_a_failure_status_line() {
        assert_eq!(
            parse_status_line(b"HTTP/1.1 503 Service Unavailable\r\n"),
            Some(503)
        );
    }

    #[test]
    fn rejects_garbage_instead_of_guessing() {
        assert_eq!(parse_status_line(b""), None);
        assert_eq!(parse_status_line(b"GARBAGE\r\n"), None);
        assert_eq!(parse_status_line(b"HTTP/1.1\r\n"), None);
        assert_eq!(parse_status_line(b"HTTP/1.1 abc OK\r\n"), None);
    }

    #[test]
    fn a_closed_port_is_not_healthy() {
        // 1 号端口在本机上不可能有我们的服务；探测必须干净地返回 false
        // 而不是 panic 或永久阻塞。
        assert!(!probe_health(1));
    }

    #[test]
    fn health_summary_parses_full_and_partial_json() {
        let full = r#"{"status":"ok","paired_devices":2,"today_cost_cny":12.34,"active_runs_count":1,"morning_briefing_enabled":true}"#;
        let parsed = parse_health_summary_json(full).expect("valid json");
        assert_eq!(parsed.paired_devices, 2);
        assert!((parsed.today_cost_cny - 12.34).abs() < 1e-6);
        assert_eq!(parsed.active_runs_count, 1);
        assert!(parsed.morning_briefing_enabled);

        let partial = r#"{"status":"ok"}"#;
        let fallback = parse_health_summary_json(partial).expect("partial json");
        assert_eq!(fallback.paired_devices, 0);
        assert!(!fallback.morning_briefing_enabled);

        assert!(parse_health_summary_json("not json").is_none());
    }

    #[test]
    fn windows_bundle_layout_is_probed_next_to_the_executable() {
        let exe = Path::new("/install/Jarvis Desktop");
        let candidates = bundled_daemon_candidates(exe);
        assert!(candidates.contains(&exe.join("daemon")));
        assert!(candidates.contains(&exe.join("resources").join("daemon")));
        // macOS 布局仍然排在最前面，Windows 改动不能改变 Mac 的探测顺序。
        assert_eq!(
            candidates[0],
            PathBuf::from("/install/Resources/daemon")
        );
    }

    #[test]
    fn the_child_is_forced_into_utf8() {
        let env = utf8_env();
        assert!(env.contains(&("PYTHONUTF8", "1")));
        assert!(env.contains(&("PYTHONIOENCODING", "utf-8")));
    }

    #[test]
    fn the_windows_store_python_stub_is_recognised() {
        assert!(is_windows_store_stub(Path::new(
            r"C:\Users\someone\AppData\Local\Microsoft\WindowsApps\python.exe"
        )));
        assert!(!is_windows_store_stub(Path::new(
            r"C:\Python312\python.exe"
        )));
    }

    #[test]
    fn a_missing_path_entry_yields_none_instead_of_panicking() {
        assert!(find_on_path(&["definitely-not-a-real-binary-xyz"], |_| false).is_none());
    }

    #[test]
    fn normalizes_dot_segments_without_touching_the_filesystem() {
        assert_eq!(
            dot_normalize(Path::new("/a/b/../c/./d")),
            PathBuf::from("/a/c/d")
        );
    }

    #[test]
    fn builds_a_loopback_console_url() {
        assert_eq!(console_url(7890), "http://127.0.0.1:7890/");
    }

    #[test]
    fn the_configured_port_is_a_real_userspace_port() {
        // 环境变量在测试进程里可能被别的用例设过，这里只断言不变量本身。
        assert!(port_from_env() >= 1024);
    }

    #[test]
    fn a_fresh_state_reports_the_documented_port_and_no_exit_code() {
        let state = CoreState::new();
        assert_eq!(state.port(), port_from_env());
        assert!(state.last_exit_code().is_none());
        assert!(!state.is_paused());
        assert!(state.pid().is_none());
        // 没有进程时收尸必须安静地返回 None，不能 panic。
        assert!(state.poll_exit().is_none());
        // 没装日志时也要能回答「路径是什么」——答案是没有。
        assert!(state.log_path().is_none());
    }

    #[test]
    fn pause_is_sticky_until_cleared() {
        let state = CoreState::new();
        state.set_paused(true);
        assert!(state.is_paused());
        state.set_paused(false);
        assert!(!state.is_paused());
    }
}
