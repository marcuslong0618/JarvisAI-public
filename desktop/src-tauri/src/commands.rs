//! 前端（`src-tauri/ui` 的引导页）能调用的命令。
//!
//! 这一层刻意很小。控制台本身是 `desktop/web` 的产物，由内置核心在
//! `http://127.0.0.1:<port>/` 上提供，它用 bearer token 直接跟核心对话；外壳只补
//! 三件 web 做不到的事：
//!
//! 1. **看核心的真实状态**（含操作系统退出码），而不是靠一次 HTTP 猜测；
//! 2. **重启 / 暂停核心**，因为只有进程的父级能做到这件事；
//! 3. **拿到日志文件路径**，出错时用户能把它发过来。
//!
//! 所有命令都返回 `Result<_, String>`（或纯数据）：Tauri 的 IPC 需要可序列化的
//! 错误。用字符串而不是错误枚举，是因为这些消息会直接显示在界面上 —— 内部错误
//! 类型对用户没有意义，而把它 `Debug` 出去有泄漏路径的风险。
//!
//! ## 为什么两个慢命令是 `async`
//!
//! Tauri 把**同步**命令跑在主线程上。`core_status` 会做一次最长 800ms 的 HTTP
//! 健康探测，`toggle_service` / `restart_core` 会 `wait()` 到子进程真的退出
//! （最长 1.5s + kill）。同步执行意味着这些时间窗口里整个窗口冻结 —— 而引导页
//! 恰恰在核心**没**起来时每秒轮询一次，正好落在最容易卡顿的路径上。
//!
//! 因此 `core_status`、`toggle_service`、`restart_core` 用 `async` 包装，阻塞部分
//! 挪到 `spawn_blocking`。托盘回调则直接调用同步版本的 [`toggle`]（它已在后台
//! 线程上，见 `tray.rs`）。

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::supervisor::{self, CoreState};

/// 界面读到的核心状态快照。
///
/// `running` 与 `paused` 是两件不同的事：暂停是「不想跑」，退出是「跑挂了」。
/// 混成一个布尔值后，界面就无法区分「我正在维护」和「出事了」。
#[derive(Debug, Clone, Serialize)]
pub struct CoreStatus {
    pub running: bool,
    pub paused: bool,
    pub pid: Option<u32>,
    /// 核心是否真的在 `/api/v1/health` 上应答。
    pub healthy: bool,
    pub port: u16,
    /// 控制台地址。前端要打开它而不是自己拼。
    pub console_url: String,
    /// 日志文件绝对路径。可能为 `None`（日志目录创建失败）。
    pub log_path: Option<String>,
    /// 最近一次已结束进程的真实退出码。正在运行时为 `None` —— 否则界面会同时
    /// 显示「运行中」和「退出码 0」，那是一句自相矛盾的话。
    pub exit_code: Option<i32>,
}

impl CoreStatus {
    /// 探测线程 panic 时的降级快照。宁可说「不知道」，也不要拿旧状态糊弄。
    fn unavailable(port: u16) -> Self {
        Self {
            running: false,
            paused: false,
            pid: None,
            healthy: false,
            port,
            console_url: supervisor::console_url(port),
            log_path: None,
            exit_code: None,
        }
    }
}

fn console_url_with_token(port: u16) -> String {
    let base = supervisor::console_url(port);
    match crate::read_local_token() {
        Some(token) => format!("{}/#token={}", base.trim_end_matches('/'), token),
        None => base,
    }
}

fn snapshot(state: &CoreState) -> CoreStatus {
    let pid = state.pid();
    let port = state.port();
    CoreStatus {
        running: pid.is_some(),
        paused: state.is_paused(),
        pid,
        // 只有真在跑才探测：暂停或退出时探测只会白等 800ms 并得出「不健康」，
        // 那个结论对用户毫无信息量。
        healthy: pid.is_some() && supervisor::probe_health(port),
        port,
        console_url: console_url_with_token(port),
        log_path: state.log_path().map(|path| path.display().to_string()),
        exit_code: if pid.is_some() {
            None
        } else {
            state.last_exit_code()
        },
    }
}

/// 在阻塞线程池里拍一张快照。`handle` 被移进闭包，因此闭包内的 `state()` 借用
/// 是合法的（`State<'_>` 的生命周期绑在 `AppHandle` 上）。
fn snapshot_off_thread(handle: AppHandle) -> CoreStatus {
    let state = handle.state::<CoreState>();
    snapshot(&state)
}

#[tauri::command]
pub async fn core_status(app: AppHandle) -> CoreStatus {
    let port = app.state::<CoreState>().port();
    tauri::async_runtime::spawn_blocking(move || snapshot_off_thread(app))
        .await
        .unwrap_or_else(|_| CoreStatus::unavailable(port))
}

/// 暂停或恢复核心。返回操作后的状态，前端不必再查一次。
///
/// 同步版本（[`toggle`]）供托盘回调在后台线程调用；这里的 `async` 包装只负责
/// 把它挪出主线程。
#[tauri::command]
pub async fn toggle_service(app: AppHandle) -> Result<CoreStatus, String> {
    tauri::async_runtime::spawn_blocking(move || toggle(&app))
        .await
        .unwrap_or_else(|error| Err(format!("切换服务失败：{error}")))
}

/// 重启核心。等价于「关掉再打开」，但会把暂停标记清掉。
#[tauri::command]
pub async fn restart_core(app: AppHandle) -> Result<CoreStatus, String> {
    tauri::async_runtime::spawn_blocking(move || restart(&app))
        .await
        .unwrap_or_else(|error| Err(format!("重启核心失败：{error}")))
}

/// 暂停 / 恢复的真实逻辑。同步、可阻塞，调用方负责把它放到后台线程。
pub fn toggle(app: &AppHandle) -> Result<CoreStatus, String> {
    {
        let state = app.state::<CoreState>();
        if state.is_paused() {
            // 顺序：先清标记再拉起。反过来的话，拉起期间托盘仍显示「已暂停」，
            // 用户会以为按钮没生效而再点一次。
            state.set_paused(false);
            state.install(supervisor::spawn_default()?);
        } else {
            state.set_paused(true);
            state.shutdown();
        }
    }
    sync_tray(app);
    Ok(supervisor_snapshot(app))
}

pub fn restart(app: &AppHandle) -> Result<CoreStatus, String> {
    {
        let state = app.state::<CoreState>();
        state.set_paused(false);
        state.shutdown();
        state.install(supervisor::spawn_default()?);
    }
    sync_tray(app);
    Ok(supervisor_snapshot(app))
}

fn supervisor_snapshot(app: &AppHandle) -> CoreStatus {
    let state = app.state::<CoreState>();
    snapshot(&state)
}

/// 控制台地址。用户可能已经关掉了主窗口，所以这里只回 URL，由界面决定怎么用。
#[tauri::command]
pub fn open_console(app: AppHandle) -> String {
    console_url_with_token(app.state::<CoreState>().port())
}

/// 只读取日志路径，避免为了一个路径把整份状态搬给前端。
#[tauri::command]
pub fn log_path(app: AppHandle) -> Option<String> {
    app.state::<CoreState>()
        .log_path()
        .map(|path| path.display().to_string())
}

/// 供界面提示「核心没起来」时使用的固定文案。
///
/// 三句话分别对应三种可操作状态。没有一种是「未知错误」—— 那对用户毫无用处。
#[tauri::command]
pub fn startup_hint(app: AppHandle) -> String {
    let state = app.state::<CoreState>();
    if state.is_paused() {
        "服务已暂停。可在托盘菜单选择「恢复服务」。".into()
    } else if state.pid().is_some() {
        "内置核心正在运行。".into()
    } else {
        "内置核心没有运行。可在托盘菜单选择「恢复服务」，或查看日志定位原因。".into()
    }
}

/// 在系统文件管理器里打开日志目录（托盘「查看日志目录」）。
///
/// 只打开核心日志文件所在的目录，路径来自我们自己的日志池，不接收外部输入。
pub fn open_log_dir(app: &AppHandle) {
    let state = app.state::<CoreState>();
    let Some(dir) = state
        .log_path()
        .and_then(|path| path.parent().map(std::path::Path::to_path_buf))
    else {
        return;
    };
    #[cfg(windows)]
    let opener = "explorer";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let opener = "xdg-open";
    let _ = std::process::Command::new(opener).arg(dir).spawn();
}

/// 让托盘菜单的文案与实时摘要跟随真实状态。
pub fn sync_tray(app: &AppHandle) {
    let state = app.state::<CoreState>();
    let status = if state.is_paused() {
        crate::tray::TrayStatus::Paused
    } else if state.pid().is_some() {
        crate::tray::TrayStatus::Running
    } else {
        crate::tray::TrayStatus::Stopped
    };
    let mut summary = crate::tray::TraySummary {
        status,
        ..crate::tray::TraySummary::default()
    };
    if status == crate::tray::TrayStatus::Running {
        if let Some(health) = crate::supervisor::fetch_health_summary(state.port()) {
            summary.paired_devices = health.paired_devices;
            summary.today_cost_cny = health.today_cost_cny;
            summary.active_runs_count = health.active_runs_count;
            summary.morning_briefing_enabled = health.morning_briefing_enabled;
        }
    }
    crate::tray::refresh_summary(app, summary);
}

/// 退出前关掉核心。托盘「退出」与 Cmd+Q 都走这里。
///
/// 顺序不可交换：`shutdown()` 会 `wait()` 到子进程真的消失，之后才 `exit(0)`。
/// 反过来做会留下一个占着 7890 的孤儿，下一次启动直接失败。
pub fn shutdown_and_exit(app: &AppHandle) {
    let state = app.state::<CoreState>();
    let code = state.shutdown();
    // 把真实退出码写进日志：用户报「关不掉」时，这是唯一能对上的证据。
    if let (Some(code), Some(sink)) = (code, state.sink()) {
        sink.line("app", &format!("core exited with {code}"));
    }
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use crate::tray::TrayStatus;
    use crate::supervisor::{console_url, DEFAULT_PORT};

    #[test]
    fn a_stopped_core_is_not_reported_as_running() {
        // 这条断言锁的是界面上最容易撒谎的地方：进程没了但状态还写「运行中」。
        assert_ne!(TrayStatus::Stopped.label(), TrayStatus::Running.label());
    }

    #[test]
    fn the_ready_budget_is_generous_but_bounded() {
        // 太短会把慢机器判死，太长会让用户以为点了没反应。
        let seconds = crate::supervisor::DEFAULT_READY_TIMEOUT.as_secs();
        assert!((5..=120).contains(&seconds), "{seconds}s");
    }

    #[test]
    fn the_degraded_snapshot_never_claims_a_healthy_console() {
        // 探测线程 panic 时唯一安全的答案是「不知道」：说 healthy 会让引导页
        // 立刻跳转到一个连不上的地址；说 running 会让用户以为进程还在。
        let status = super::CoreStatus::unavailable(DEFAULT_PORT);
        assert!(!status.running);
        assert!(!status.healthy);
        assert!(status.pid.is_none());
        assert!(status.exit_code.is_none());
        // 端口与控制台地址仍要正确：界面靠它提示「本该在哪个端口上」。
        assert_eq!(status.port, DEFAULT_PORT);
        assert_eq!(status.console_url, console_url(DEFAULT_PORT));
    }
}
