//! Jarvis Desktop 的 Tauri 2 外壳。
//!
//! 职责边界（**唯一**一条规则）：Rust 侧只管「进程与窗口」，一切业务都在
//! `desktop/web`（React，由核心托管）与 `desktop/daemon`（Python）里。
//!
//! 为什么不把业务搬进 Rust：核心已经是 FastAPI 服务，界面已经是 React 控制台，
//! 再写一遍就意味着两套真相。外壳只做 web 做不到的：拉进程、杀进程树、托盘。
//!
//! ## 窗口内容：核心托管的控制台，不是打包副本
//!
//! 主窗口最终显示的是 `http://127.0.0.1:<port>/` —— 由内置 Python 核心自己
//! 托管的那份 `desktop/web` 构建产物。这样登录态、`localStorage` 里的 bearer
//! token、`fetch` 的相对路径 `/api/v1`、全部和浏览器里打开时完全一致：一份前端，
//! 两条打开路径，不会出现「网页版能做的事应用里做不了」。
//!
//! 代价是窗口必须等核心起来。这件事由 [`WAITING_PAGE`] 那张自包含等待页负责：
//! 它通过 IPC 调 `core_status`（Rust 侧做真实 HTTP 健康探测），就绪后
//! `location.replace` 到控制台。**不做跨域 fetch** —— 等待页的 origin 是
//! `tauri://localhost`，向 loopback 发 XHR 会被 CORS 拦掉，而给核心放开 CORS
//! 等于为了让引导页少写十行代码，让任意网页都能打这个本地服务。
//!
//! 窗口本身由 `tauri.conf.json` 声明（`label = "main"`），不在这里用
//! `WebviewWindowBuilder` 拼：静态配置少一处 `url::Url` 类型依赖，也让
//! 「窗口叫什么、多大、是不是主窗口」这件事只有一份来源。
//!
//! ## 关闭窗口 = 隐藏
//!
//! 用户按下 X 时的心理预期是「界面收起来」，不是「我的记忆服务和手机连接全断了」。
//! 真正退出要给三个入口（托盘「退出」、系统菜单、Dock/任务栏退出），它们都走
//! `shutdown_and_exit`，因此核心一定会先被关掉再退进程。

mod commands;
mod logs;
mod supervisor;
mod tray;

use std::path::PathBuf;
use tauri::{Manager, WindowEvent};

use logs::LogSink;
use supervisor::CoreState;

/// 引导页源码。用 `include_str!` 而不是在 Rust 里拼字符串：
///
/// - 拼字符串意味着 URL/端口要手工转义进 JS，漏掉一处转义就是注入点；
/// - 现在页面一个插值都没有，测试可以直接对文件内容做断言（见下方 `tests`）。
#[cfg_attr(not(test), allow(dead_code))]
const WAITING_PAGE: &str = include_str!("../ui/index.html");

/// 启动内置核心并把它的输出接进日志。
///
/// 失败**不**阻断窗口：界面必须能打开，否则用户连「为什么失败」都看不到。
/// 失败原因写进日志与托盘状态，引导页会通过 `startup_hint` 读到一句可操作的话。
fn start_core(app: &tauri::AppHandle) {
    let state = app.state::<CoreState>();
    if state.is_paused() {
        return;
    }
    let sink = state.sink();

    let spec = match supervisor::resolve_spec() {
        Ok(spec) => spec,
        Err(error) => {
            if let Some(sink) = &sink {
                sink.line("app", &format!("core not started: {error}"));
            }
            commands::sync_tray(app);
            return;
        }
    };
    let port = spec.port;

    match supervisor::CoreProcess::spawn(spec) {
        Ok(process) => {
            let pid = process.pid();
            let mut process = process;
            let (stdout, stderr) = process.take_pipes();
            // 管道必须立刻接上：不读的话子进程写满缓冲区会阻塞在 write()，
            // 于是「核心莫名其妙卡住」而退出码一切正常。
            if let Some(sink) = sink.clone() {
                logs::forward(sink, stdout, stderr);
            }
            state.install(process);
            if let Some(sink) = &sink {
                sink.line("app", &format!("core spawned pid={pid} port={port}"));
            }
            // 就绪探测放在后台：阻塞 setup 会让窗口晚两秒才出现。
            let handle = app.clone();
            std::thread::spawn(move || {
                let ready = supervisor::wait_until_ready(port, supervisor::DEFAULT_READY_TIMEOUT);
                let state = handle.state::<CoreState>();
                if let Some(sink) = state.sink() {
                    sink.line(
                        "app",
                        if ready {
                            "core reported healthy"
                        } else {
                            "core did not answer /api/v1/health in time"
                        },
                    );
                }
                commands::sync_tray(&handle);
            });
        }
        Err(error) => {
            if let Some(sink) = &sink {
                sink.line("app", &format!("core spawn failed: {error}"));
            }
            commands::sync_tray(app);
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        // 同一台机器上跑两个外壳会争同一个端口，第二个必然失败，而用户看到的是
        // 「打开了但一片空白」。第二个实例改成把已有窗口叫到前台。
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        tray::quick_chat(app);
                    }
                })
                .build(),
        )
        .manage(CoreState::new())
        .manage(tray::TrayState::default())
        .plugin(local_token_plugin())
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                let host = payload.url().host_str().unwrap_or("");
                if matches!(host, "127.0.0.1" | "localhost") {
                    if let Some(token) = read_local_token() {
                        let _ = webview.eval(&build_token_init_script(&token));
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::core_status,
            commands::toggle_service,
            commands::restart_core,
            commands::open_console,
            commands::log_path,
            commands::startup_hint,
        ])
        .setup(|app| {
            // 日志尽量早接上：核心启动失败的原因只能写在这里。
            if let Some(home) = desktop_home() {
                match LogSink::open(&home) {
                    Ok(sink) => app.state::<CoreState>().set_sink(sink),
                    Err(error) => eprintln!("jarvis: cannot open log file: {error}"),
                }
            }
            // 托盘先建：核心启动失败时，它是用户唯一可操作的重试入口。
            tray::build(app.handle(), app.default_window_icon().cloned())?;
            register_quick_chat_shortcut(app.handle());
            start_core(app.handle());
            watch_core(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // 隐藏而不是退出：见文件头的说明。
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build the Jarvis Desktop app")
        .run(|app, event| match event {
            // macOS 的 Cmd+Q 会走到这里。先关核心再退：留下孤儿进程占着 7890
            // 端口，下次启动就会失败，而用户完全看不到原因。
            tauri::RunEvent::ExitRequested { api, .. } => {
                if app.state::<CoreState>().pid().is_some() {
                    api.prevent_exit();
                    commands::shutdown_and_exit(app);
                }
            }
            // macOS 点 Dock 图标时，若主窗口此前仅被隐藏则重新唤起。
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } => {
                if !has_visible_windows {
                    tray::show_main(app);
                }
            }
            // 兜底：任何退出路径都必须收尾，`shutdown` 是幂等的。
            tauri::RunEvent::Exit => {
                app.state::<CoreState>().shutdown();
            }
            _ => {}
        });
}

/// 监视核心是否在我们不知情时退出（崩溃、被外部杀掉）。
///
/// 没有这个线程，核心崩掉之后：托盘仍写着「运行中」（`pid` 还在），`core_status` 仍报告
/// `running: true`，引导页则永远转圈。`poll_exit` 只在这里被调用，它是唯一的收尸入口；
/// 暂停 / 重启走的是 `shutdown`，会先把进程从状态里拿走，所以这里返回 `Some` 时一定是
/// 「非预期退出」。
fn register_quick_chat_shortcut(app: &tauri::AppHandle) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    if let Err(error) = app.global_shortcut().register("Alt+Space") {
        if let Some(sink) = app.state::<CoreState>().sink() {
            sink.line(
                "app",
                &format!("global shortcut Alt+Space unavailable (degraded): {error}"),
            );
        }
    }
}

fn watch_core(app: &tauri::AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        let mut tick: u32 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            tick = tick.wrapping_add(1);
            let state = handle.state::<CoreState>();
            if let Some(code) = state.poll_exit() {
                if let Some(sink) = state.sink() {
                    sink.line("app", &format!("core exited unexpectedly with {code}"));
                }
                commands::sync_tray(&handle);
            } else if tick % 15 == 0 && !state.is_paused() && state.pid().is_some() {
                commands::sync_tray(&handle);
            }
        }
    });
}

/// `~/.jarvis-desktop`（Windows：`%USERPROFILE%\.jarvis-desktop`），与 daemon 一致。
///
/// 两边必须解到同一个目录，否则外壳写到一处、核心在另一处建 `token`，控制台就
/// 永远提示「令牌不对」。
fn desktop_home() -> Option<PathBuf> {
    if let Ok(raw) = std::env::var("JARVIS_DESKTOP_HOME") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    let base = if cfg!(windows) {
        std::env::var_os("USERPROFILE")
    } else {
        std::env::var_os("HOME")
    }?;
    Some(PathBuf::from(base).join(".jarvis-desktop"))
}

/// 读取本机守护进程生成的访问令牌（`~/.jarvis-desktop/token` 或 `%USERPROFILE%\.jarvis-desktop\token`）。
pub(crate) fn read_local_token() -> Option<String> {
    let path = desktop_home()?.join("token");
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// 构造在 WebView 首次渲染前静默注入令牌的初始化脚本。
pub(crate) fn build_token_init_script(token: &str) -> String {
    let json_token = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        "(function(){{try{{var t={json_token};window.__JARVIS_LOCAL_TOKEN__=t;window.localStorage.setItem(\"jarvis.desktop.token\",t);}}catch(_){{}}}})();"
    )
}

fn local_token_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let mut builder = tauri::plugin::Builder::new("jarvis-local-token");
    if let Some(token) = read_local_token() {
        builder = builder.js_init_script(build_token_init_script(&token));
    }
    builder.build()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 引导页是打包版唯一的「核心还没起来」体验，且没有 Rust 侧插值，
    /// 所以这些断言可以放心地对文件内容做。
    #[test]
    fn the_waiting_page_asks_rust_instead_of_cross_origin_fetching() {
        // 从 `tauri://localhost` 向 `127.0.0.1` 发 XHR 会被 CORS 拦掉。
        // 走 `core_status` 命令是唯一不要求核心放开 CORS 的路径。
        assert!(WAITING_PAGE.contains("core_status"), "{}", WAITING_PAGE.len());
        assert!(
            WAITING_PAGE.contains("__TAURI__"),
            "withGlobalTauri must be on for the waiting page to reach IPC"
        );
    }

    #[test]
    fn the_waiting_page_gives_up_instead_of_spinning_forever() {
        // 90 次 × 1000ms 约 90 秒：足够慢机器冷启动，又不会无限安静地转下去。
        assert!(WAITING_PAGE.contains("MAX_ATTEMPTS"), "{}", WAITING_PAGE.len());
        assert!(WAITING_PAGE.contains("内置核心没有应答"), "{}", WAITING_PAGE.len());
    }

    #[test]
    fn the_failure_message_points_at_the_tray_menu() {
        // 等待页失败时唯一的可操作出路是托盘菜单，文案必须指过去，
        // 否则用户只能强杀进程。
        assert!(WAITING_PAGE.contains("「恢复服务」"), "{}", WAITING_PAGE.len());
    }

    #[test]
    fn the_waiting_page_replaces_history_instead_of_pushing() {
        // assign 会把等待页留在历史里，用户点后退就掉回一张死页面。
        assert!(WAITING_PAGE.contains("location.replace"), "{}", WAITING_PAGE.len());
    }

    #[test]
    fn the_ready_budget_is_generous_but_bounded() {
        // 太短会把慢机器判死，太长会让用户以为点了没反应。
        let seconds = supervisor::DEFAULT_READY_TIMEOUT.as_secs();
        assert!((5..=120).contains(&seconds), "{seconds}s");
    }

    #[test]
    fn the_log_directory_and_the_core_agree_on_one_home() {
        // 两边解到不同目录时，控制台会永远提示「令牌不对」。
        let home = desktop_home().expect("a home directory on any supported OS");
        assert!(home.ends_with(".jarvis-desktop"), "{}", home.display());
    }

    #[test]
    fn token_init_script_sets_window_global_and_local_storage_safely() {
        let script = build_token_init_script("tok\"en'123");
        assert!(script.contains("window.__JARVIS_LOCAL_TOKEN__=t"));
        assert!(script.contains("window.localStorage.setItem(\"jarvis.desktop.token\",t)"));
        assert!(script.contains("\"tok\\\"en'123\""));
    }
}
