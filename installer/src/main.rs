//! LeafStarter 安装 / 卸载程序：无边框窗口 + 网页界面（ui/setup.html），装的东西用 brotli 压在程序里。
//!
//! - 带安装包（LS_PAYLOAD）编出来的是安装程序；不带的是卸载程序，安装时作为 uninstall.exe 一起装进去
//! - 命令行和以前的 NSIS 安装包一样：`/S` 静默安装（或卸载），`/D=<目录>` 指定安装位置（放在最后，可以带空格）
//! - 卸载程序从安装目录里运行时，先把自己复制到临时目录再起来，这样才能把安装目录删干净
//! - 界面只加载程序里自带的这一页，不跳转到任何网页；「开源许可」之类的链接交给系统浏览器打开

#![windows_subsystem = "windows"]

mod ops;

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use serde_json::{json, Value};
use tao::dpi::{LogicalSize, PhysicalPosition};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon, WindowBuilder};
use wry::{NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows};

static PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.br"));
const UI: &str = include_str!("../ui/setup.html");
const LOGO: &str = include_str!("../../src/logo.svg");
const WEBVIEW2_URL: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

enum Ev {
    Ipc(String),
    Js(String),
    Idle,
}

#[derive(Clone)]
enum Mode {
    Install,
    /// 卸载：装在哪
    Uninstall(PathBuf),
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let silent = args.iter().any(|a| a.eq_ignore_ascii_case("/S") || a == "--silent");
    let me = std::env::current_exe().unwrap_or_default();

    let mode = if PAYLOAD.is_empty() {
        match args.iter().position(|a| a == "--uninstall-in").and_then(|i| args.get(i + 1)) {
            Some(d) => Mode::Uninstall(PathBuf::from(d)),
            None => {
                // 从安装目录里直接运行：复制到临时目录再起
                let dir = me.parent().map(Path::to_path_buf).unwrap_or_default();
                let tmp = std::env::temp_dir().join(format!("LeafStarter-uninstall-{}.exe", std::process::id()));
                if std::fs::copy(&me, &tmp).is_err() {
                    ops::message_box("无法启动卸载程序，请稍后重试。", false);
                    std::process::exit(1);
                }
                let d = dir.to_string_lossy().to_string();
                let mut a = vec!["--uninstall-in", d.as_str()];
                if silent {
                    a.push("/S");
                }
                std::process::exit(if ops::spawn_detached(&tmp, &a) { 0 } else { 1 });
            }
        }
    } else {
        Mode::Install
    };
    let temp_copy = matches!(mode, Mode::Uninstall(_));

    if let Mode::Uninstall(dir) = &mode {
        if !ops::looks_installed(dir) {
            if !silent {
                ops::message_box("没有找到要卸载的 LeafStarter。", false);
            }
            ops::delete_later(&[me], &[]);
            std::process::exit(1);
        }
    }

    if silent {
        let code = match &mode {
            Mode::Install => {
                let dir = nsis_dir(&args).unwrap_or_else(ops::default_dir);
                let desktop = ops::installed().is_none() || ops::desktop_shortcut_exists();
                match ops::install(PAYLOAD, &ops::Options { dir, desktop }, &mut |_, _, _| {}) {
                    Ok(()) => 0,
                    Err(_) => 1,
                }
            }
            Mode::Uninstall(dir) => match ops::uninstall(dir, false, &mut |_, _, _| {}) {
                Ok(()) => 0,
                Err(_) => 1,
            },
        };
        if temp_copy {
            ops::delete_later(&[me], &[]);
        }
        std::process::exit(code);
    }

    run_ui(mode, nsis_dir(&args), me, temp_copy);
}

/// NSIS 风格的 /D=<目录>：它总在最后、不加引号，路径里的空格把它拆成了好几个参数，拼回去
fn nsis_dir(args: &[String]) -> Option<PathBuf> {
    let i = args.iter().position(|a| a.get(..3).is_some_and(|p| p.eq_ignore_ascii_case("/D=")))?;
    let s = args[i..].join(" ");
    let p = s[3..].trim().trim_matches('"');
    (!p.is_empty()).then(|| PathBuf::from(p))
}

fn js(proxy: &EventLoopProxy<Ev>, msg: Value) {
    let _ = proxy.send_event(Ev::Js(format!("window.ls && ls.on({msg})")));
}

/// 进度：只在千分比变了的时候往界面送
fn reporter(proxy: EventLoopProxy<Ev>) -> impl FnMut(u64, u64, &str) {
    let mut last = (u64::MAX, String::new());
    move |done, total, text| {
        let per = done * 1000 / total.max(1);
        if per != last.0 || text != last.1 {
            last = (per, text.to_string());
            js(&proxy, json!({ "type": "progress", "per": per, "text": text }));
        }
    }
}

fn run_ui(mode: Mode, preset_dir: Option<PathBuf>, me: PathBuf, temp_copy: bool) {
    let event_loop = EventLoopBuilder::<Ev>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let uninstall = matches!(mode, Mode::Uninstall(_));
    let window = WindowBuilder::new()
        .with_title(if uninstall { "卸载 LeafStarter" } else { "安装 LeafStarter" })
        .with_decorations(false)
        .with_resizable(false)
        .with_inner_size(LogicalSize::new(560.0, 360.0))
        .with_visible(false)
        .with_undecorated_shadow(true)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .build(&event_loop)
        .expect("建不了窗口");
    ops::round_corners(window.hwnd());
    if let Some(m) = window.current_monitor() {
        let (ms, mp, ws) = (m.size(), m.position(), window.outer_size());
        window.set_outer_position(PhysicalPosition::new(mp.x + (ms.width as i32 - ws.width as i32) / 2, mp.y + (ms.height as i32 - ws.height as i32) / 2));
    }

    // 网页数据放临时目录，不要在安装包旁边留一个 .WebView2 文件夹；退出后删掉
    let web_dir = std::env::temp_dir().join(format!("LeafStarterSetup-{}", std::process::id()));
    let mut ctx = WebContext::new(Some(web_dir.clone()));
    let logo = LOGO.replacen("<svg ", "<svg class=\"logo-svg\" aria-hidden=\"true\" ", 1);
    let page = UI.replace("{{LOGO}}", &logo).replace("{{MODE}}", if uninstall { "uninstall" } else { "install" });
    let ipc = proxy.clone();
    let mut browser_args = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection".to_string();
    // 调试版：LS_SETUP_CDP=<端口> 打开调试端口，测试时用来读界面
    if cfg!(debug_assertions) {
        if let Ok(port) = std::env::var("LS_SETUP_CDP") {
            browser_args.push_str(&format!(" --remote-debugging-port={}", port.trim()));
        }
    }
    let built = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_additional_browser_args(browser_args)
        .with_html(page)
        .with_background_color((244, 242, 236, 255))
        .with_devtools(cfg!(debug_assertions))
        .with_hotkeys_zoom(false)
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(false)
        .with_navigation_handler(|url| url.starts_with("about:") || url.starts_with("data:"))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |req| {
            let _ = ipc.send_event(Ev::Ipc(req.into_body()));
        })
        .build(&window);
    let webview = match built {
        Ok(w) => w,
        Err(_) => {
            if ops::message_box("LeafStarter 需要 Microsoft Edge WebView2 运行时才能运行，这台电脑上还没有安装。\n\n是否现在打开微软的下载页面？装好后重新运行安装程序即可。", true) {
                ops::open_url(WEBVIEW2_URL);
            }
            std::process::exit(1);
        }
    };

    let busy = Rc::new(Cell::new(false));
    let installed_dir: Rc<std::cell::RefCell<Option<PathBuf>>> = Rc::default();
    let hwnd = window.hwnd();
    let quit = move |control_flow: &mut ControlFlow| {
        let files = if temp_copy { vec![me.clone()] } else { vec![] };
        ops::delete_later(&files, std::slice::from_ref(&web_dir));
        *control_flow = ControlFlow::Exit;
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } if !busy.get() => quit(control_flow),
            Event::UserEvent(Ev::Js(code)) => {
                let _ = webview.evaluate_script(&code);
            }
            Event::UserEvent(Ev::Idle) => busy.set(false),
            Event::UserEvent(Ev::Ipc(body)) => {
                let Ok(m) = serde_json::from_str::<Value>(&body) else { return };
                match m["cmd"].as_str().unwrap_or("") {
                    "ready" => {
                        js(&proxy, init_state(&mode, preset_dir.as_deref()));
                        window.set_visible(true);
                        window.set_focus();
                    }
                    "drag" => {
                        let _ = window.drag_window();
                    }
                    "min" => window.set_minimized(true),
                    "close" if !busy.get() => quit(control_flow),
                    "open" => ops::open_url(m["url"].as_str().unwrap_or("")),
                    "browse" => {
                        let (p, start) = (proxy.clone(), PathBuf::from(m["dir"].as_str().unwrap_or("")));
                        std::thread::spawn(move || {
                            if let Some(d) = ops::pick_folder(hwnd, &start) {
                                let d = ops::normalize_pick(&d);
                                js(&p, dir_state(&d));
                            }
                        });
                    }
                    "install" if !busy.get() => {
                        let dir = PathBuf::from(m["dir"].as_str().unwrap_or(""));
                        if let Err(e) = ops::check_dir(&dir) {
                            js(&proxy, json!({ "type": "error", "text": e }));
                            return;
                        }
                        if !m["force"].as_bool().unwrap_or(false) && !ops::running(&dir.join(ops::EXE)).is_empty() {
                            js(&proxy, json!({ "type": "running" }));
                            return;
                        }
                        busy.set(true);
                        *installed_dir.borrow_mut() = Some(dir.clone());
                        let opts = ops::Options { dir, desktop: m["desktop"].as_bool().unwrap_or(true) };
                        let p = proxy.clone();
                        std::thread::spawn(move || {
                            let r = ops::install(PAYLOAD, &opts, &mut reporter(p.clone()));
                            js(&p, match r {
                                Ok(()) => json!({ "type": "done" }),
                                Err(e) => json!({ "type": "error", "text": e }),
                            });
                            let _ = p.send_event(Ev::Idle);
                        });
                    }
                    "uninstall" if !busy.get() => {
                        let Mode::Uninstall(dir) = &mode else { return };
                        if !m["force"].as_bool().unwrap_or(false) && !ops::running(&dir.join(ops::EXE)).is_empty() {
                            js(&proxy, json!({ "type": "running" }));
                            return;
                        }
                        busy.set(true);
                        let (dir, purge, p) = (dir.clone(), m["purge"].as_bool().unwrap_or(false), proxy.clone());
                        std::thread::spawn(move || {
                            let r = ops::uninstall(&dir, purge, &mut reporter(p.clone()));
                            js(&p, match r {
                                Ok(()) => json!({ "type": "done" }),
                                Err(e) => json!({ "type": "error", "text": e }),
                            });
                            let _ = p.send_event(Ev::Idle);
                        });
                    }
                    "launch" if !busy.get() => {
                        if let Some(d) = installed_dir.borrow().as_ref() {
                            ops::spawn_detached(&d.join(ops::EXE), &[]);
                        }
                        quit(control_flow);
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    });
}

fn dir_state(d: &Path) -> Value {
    json!({ "type": "dir", "dir": d.to_string_lossy(), "error": ops::check_dir(d).err(), "free": ops::free_space(d) })
}

fn init_state(mode: &Mode, preset: Option<&Path>) -> Value {
    match mode {
        Mode::Install => {
            let h = ops::header(PAYLOAD);
            let installed = ops::installed();
            let dir = preset.map(Path::to_path_buf).unwrap_or_else(ops::default_dir);
            json!({
                "type": "init", "mode": "install",
                "name": ops::ident().name,
                "version": h.as_ref().map(|h| h.version.clone()).unwrap_or_default(),
                "size": h.as_ref().map(|h| h.files.iter().map(|f| f.size).sum::<u64>()).unwrap_or(0),
                "installed": installed.as_ref().map(|(_, v)| v.clone()),
                // 第一次装默认建桌面快捷方式；覆盖安装时按用户现在有没有
                "desktop": installed.is_none() || ops::desktop_shortcut_exists(),
                "dir": dir.to_string_lossy(),
                "dirError": ops::check_dir(&dir).err(),
                "free": ops::free_space(&dir),
            })
        }
        Mode::Uninstall(dir) => json!({
            "type": "init", "mode": "uninstall",
            "name": ops::ident().name,
            "version": ops::installed().map(|(_, v)| v).unwrap_or_default(),
            "dir": dir.to_string_lossy(),
        }),
    }
}
