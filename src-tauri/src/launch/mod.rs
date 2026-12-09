//! 启动核心：版本解析 → 补全文件 → 挑 Java → 解压 natives → 拼参数 → 拉起进程。

pub mod args;
pub mod bisect;
pub mod crash;
pub mod files;
pub mod jvm;
pub mod logfmt;
pub mod natives;
pub mod process;
pub mod resolve;
pub mod unixsock;
pub mod window;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};

use crate::auth::LaunchAuth;
use crate::base::net::{Net, Progress};
use crate::game::{install, java};

/// 实例设置里和启动有关的几项；都不填就是自动
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    pub memory_mb: Option<u32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fullscreen: bool,
    /// 无边框全屏：按窗口模式启动，窗口出来后去掉边框铺满屏幕。不切显示模式，
    /// 开游戏、切到桌面再切回来都不会黑屏（独占全屏在开了 HDR 的显示器上每次都要黑几秒）
    pub borderless: bool,
    /// 用户自己在实例设置里填的 JVM 参数（只能用户本人填，整合包和同步都带不进来）
    pub jvm_args: String,
    /// 指定 Java 可执行文件；空的就自动挑
    pub java_path: String,
    /// 性能调度（5.8）：强制用高性能显卡、进程优先级高于正常、切到后台不降速
    pub gpu_high: bool,
    pub priority_high: bool,
    pub no_throttle: bool,
    /// 低配优化包加进来的文件（撤掉时只删这些）
    pub perf_mods: Vec<String>,
    /// 从哪个整合包装的：{ format, name, version, project? }
    pub pack: Option<serde_json::Value>,
    /// 启动后直接进这个服务器（host:port，IPv6 写成 [地址]:端口）；只这一次，不存进实例设置
    #[serde(default, skip_serializing)]
    pub join: Option<String>,
}

pub struct Prepared {
    pub java: PathBuf,
    pub java_major: u32,
    pub args: Vec<String>,
    pub game_dir: PathBuf,
    pub natives_dir: PathBuf,
    pub tune: process::Tune,
}

/// 进度：(阶段, 百分比, 说明)
pub type Report = Arc<dyn Fn(&str, u32, String) + Send + Sync>;

/// 没写 component 时按大版本号猜官方运行时的名字
fn default_component(major: u32) -> &'static str {
    match major {
        0..=8 => "jre-legacy",
        9..=16 => "java-runtime-alpha",
        17..=20 => "java-runtime-gamma",
        21..=24 => "java-runtime-delta",
        _ => "java-runtime-epsilon",
    }
}

pub async fn prepare(net: &Arc<Net>, data_dir: &Path, root: &Path, name: &str, auth: &LaunchAuth, opts: &Options, report: Report) -> Result<Prepared> {
    let r = resolve::resolve(root, name)?;
    files::check_generated(&r.json, root)?;
    let (game_dir, _) = crate::instance::game_dir(root, name);
    std::fs::create_dir_all(&game_dir)?;
    // 官方要求先更新、mods 里有已知有害的文件：不启动（notice.rs）
    {
        let (dd, gd) = (data_dir.to_path_buf(), game_dir.clone());
        tokio::task::spawn_blocking(move || crate::notice::check_game(&dd, &gd)).await??;
    }

    // 文件：缺的补上，进度按字节算
    report("files", 0, "检查文件".into());
    let prog = Arc::new(Progress::default());
    let jobs = files::required(net, root, &r, &prog).await?;
    let missing = files::missing(jobs).await;
    if !missing.is_empty() {
        let n = missing.len();
        report("files", 1, format!("补上缺的 {} 个文件", n));
        let (p2, rep2) = (prog.clone(), report.clone());
        let ticker = tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(400)).await;
                let total = p2.bytes_total.load(Ordering::Relaxed).max(1);
                let pct = (p2.bytes_done.load(Ordering::Relaxed) * 100 / total).min(99) as u32;
                rep2("files", pct.max(1), format!("补上缺的 {} 个文件", n));
            }
        });
        let res = install::download_all(net, &missing, &prog).await;
        ticker.abort();
        res.context("补文件的时候有文件没下载成功")?;
    }
    report("files", 100, "文件都在".into());
    let game_assets = files::legacy_assets(&r.json, root, &game_dir)?;

    // Java
    let (need, component) = jvm::need_of(&r.json);
    let (java_path, java_major) = if !opts.java_path.trim().is_empty() {
        let p = PathBuf::from(opts.java_path.trim());
        if !p.is_file() {
            bail!("实例设置里指定的 Java 不存在：{}", p.display());
        }
        let major = java::detect(data_dir).iter().find(|j| std::path::Path::new(&j.path) == p).map(|j| j.major).unwrap_or(need);
        (p, major)
    } else {
        let list = java::detect(data_dir);
        match jvm::choose(&list, need) {
            Some(j) => (PathBuf::from(&j.path), j.major),
            None => {
                report("java", 0, format!("下载 Java {}", need));
                let comp = component.unwrap_or_else(|| default_component(need).to_string());
                let p = java::download_runtime(net, data_dir, &Arc::new(Progress::default()), Some(&comp)).await.with_context(|| format!("这个版本要 Java {}，本机没有，下载也没成功", need))?;
                (p, need)
            }
        }
    };
    report("java", 100, format!("Java {}", java_major));
    // 强制用独显：开了就给这个 Java 设「高性能」，关了就撤掉我们设的那条
    if let Err(e) = crate::base::gpu::prefer_high(&java_path, opts.gpu_high) {
        eprintln!("显卡偏好没设上：{e:#}");
    }

    // natives
    let natives_dir = root.join("versions").join(name).join(format!("{}-natives", name));
    natives::extract(&r.json, &root.join("libraries"), &natives_dir)?;

    // 外置登录：authlib-injector 放在所有参数最前面
    let agent = match &auth.ygg {
        Some((api, meta)) => {
            report("java", 100, "准备外置登录".into());
            let jar = crate::auth::ygg::ensure_agent(data_dir).await?;
            vec![format!("-javaagent:{}={}", jar.display(), api), format!("-Dauthlibinjector.yggdrasil.prefetched={}", crate::base::util::base64(meta.as_bytes()))]
        }
        None => vec![],
    };

    // 参数
    if opts.join.as_deref().is_some_and(|j| !j.trim().is_empty()) {
        skip_onboarding(&game_dir);
    }
    default_lang(&game_dir, &r.json, system_lang());
    if opts.borderless {
        windowed_options(&game_dir);
    }
    let mut args = build_args(&r, root, name, &game_dir, &game_assets, &natives_dir, auth, opts, java_major)?;
    args.splice(0..0, agent);
    if java_major >= 16 {
        if let Some(a) = unixsock::java_arg(data_dir) {
            args.insert(0, a);
        }
    }
    let tune = process::Tune { priority: opts.priority_high, no_throttle: opts.no_throttle, borderless: opts.borderless };
    Ok(Prepared { java: java_path, java_major, args, game_dir, natives_dir, tune })
}

#[allow(clippy::too_many_arguments)]
fn build_args(r: &resolve::Resolved, root: &Path, name: &str, game_dir: &Path, game_assets: &Path, natives_dir: &Path, auth: &LaunchAuth, opts: &Options, _java_major: u32) -> Result<Vec<String>> {
    let json = &r.json;
    let main = json.get("mainClass").and_then(|m| m.as_str()).context("版本文件里没有 mainClass，这个版本装得不完整")?;
    let width = opts.width.unwrap_or(854);
    let height = opts.height.unwrap_or(480);
    // 无边框全屏用默认大小起窗口，出来后再铺满
    let fullscreen = opts.fullscreen && !opts.borderless;
    let custom_res = !fullscreen && !opts.borderless && (opts.width.is_some() || opts.height.is_some());
    let f = args::Features { custom_resolution: custom_res };
    let libs = root.join("libraries");
    let sep = if cfg!(windows) { ";" } else { ":" };
    let cp = args::classpath(json, &libs, &r.jar).iter().map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>().join(sep);
    let s = |p: &Path| p.to_string_lossy().into_owned();
    let vars: HashMap<&str, String> = HashMap::from([
        ("auth_player_name", auth.name.clone()),
        ("version_name", name.to_string()),
        ("game_directory", s(game_dir)),
        ("assets_root", s(&root.join("assets"))),
        ("game_assets", s(game_assets)),
        ("assets_index_name", json.get("assetIndex").and_then(|i| i.get("id")).and_then(|i| i.as_str()).unwrap_or("legacy").to_string()),
        ("auth_uuid", auth.uuid.clone()),
        ("auth_access_token", auth.token.clone()),
        ("auth_session", auth.token.clone()),
        ("clientid", String::new()),
        ("auth_xuid", "0".to_string()),
        ("user_type", auth.user_type.to_string()),
        ("user_properties", "{}".to_string()),
        ("version_type", "LeafStarter".to_string()),
        ("natives_directory", s(natives_dir)),
        ("launcher_name", "LeafStarter".to_string()),
        ("launcher_version", env!("CARGO_PKG_VERSION").to_string()),
        ("classpath", cp),
        ("classpath_separator", sep.to_string()),
        ("library_directory", s(&libs)),
        ("resolution_width", width.to_string()),
        ("resolution_height", height.to_string()),
    ]);

    let mem = opts.memory_mb.unwrap_or_else(|| jvm::auto_memory_mb(jvm::total_memory_mb()));
    // 用户在 JVM 参数里自己选了垃圾回收器（-XX:+UseZGC 这类）：不再加 G1 那套，两个一起 JVM 会拒绝启动
    let own_gc = opts.jvm_args.split_whitespace().any(|a| a.starts_with("-XX:+Use") && a.ends_with("GC"));
    let gc: Vec<String> = if own_gc {
        vec![]
    } else {
        ["-XX:+UseG1GC", "-XX:+UnlockExperimentalVMOptions", "-XX:G1NewSizePercent=20", "-XX:G1ReservePercent=20", "-XX:MaxGCPauseMillis=50", "-XX:G1HeapRegionSize=32M"].map(String::from).to_vec()
    };
    let mut out: Vec<String> = vec![format!("-Xmx{}m", mem)];
    out.extend(gc);
    out.extend([
        // 日志按 UTF-8 输出，启动器这边读得懂中文
        "-Dstdout.encoding=UTF-8".into(),
        "-Dstderr.encoding=UTF-8".into(),
    ]);
    out.extend(opts.jvm_args.split_whitespace().map(String::from));
    // 新写法的 jvm 参数里没有 classpath（老版本，或者继承老版本、只写了几条额外参数的加载器版本）：先补上老写法的那几条
    let jvm = json.get("arguments").and_then(|a| a.get("jvm"));
    if !jvm.is_some_and(|j| j.to_string().contains("${classpath}")) {
        out.extend(
            ["-Djava.library.path=${natives_directory}", "-Dminecraft.launcher.brand=${launcher_name}", "-Dminecraft.launcher.version=${launcher_version}", "-cp", "${classpath}"]
                .iter()
                .map(|a| args::fill(a, &vars)),
        );
    }
    out.extend(args::collect(jvm, f).iter().map(|a| args::fill(a, &vars)));
    // 官方的 log4j 配置（顺带堵上老版本的 log4j 漏洞）
    if let Some(client) = json.get("logging").and_then(|l| l.get("client")) {
        let id = client.get("file").and_then(|f| f.get("id")).and_then(|i| i.as_str());
        let arg = client.get("argument").and_then(|a| a.as_str());
        if let (Some(id), Some(arg)) = (id, arg) {
            let p = root.join("assets").join("log_configs").join(id);
            if p.is_file() {
                out.push(arg.replace("${path}", &s(&p)));
            }
        }
    }
    out.push(main.to_string());
    // 新写法的 game 参数里有用户名就用它；没有（老版本，或者继承老版本的加载器版本只写了几条额外的）就先用老写法那一行
    let game = json.get("arguments").and_then(|a| a.get("game"));
    if !game.is_some_and(|g| g.to_string().contains("${auth_player_name}")) {
        let legacy = json.get("minecraftArguments").and_then(|m| m.as_str()).unwrap_or("");
        out.extend(legacy.split_whitespace().map(|a| args::fill(a, &vars)));
        if custom_res {
            out.extend(["--width".into(), width.to_string(), "--height".into(), height.to_string()]);
        }
    }
    out.extend(args::collect(game, f).iter().map(|a| args::fill(a, &vars)));
    if fullscreen {
        out.push("--fullscreen".into());
    }
    if let Some(j) = opts.join.as_deref().map(str::trim).filter(|j| !j.is_empty()) {
        out.extend(join_args(json, j));
    }
    Ok(out)
}

/// 直接进服务器时，新实例第一次打开会先停在「无障碍设置」引导页，等点了继续才进服务器：把它关掉。
/// options.txt 还没有时只在没有「默认选项」类 Mod 的模板时才新建（有模板的话改模板，不抢它的活）
fn skip_onboarding(game_dir: &Path) {
    let fix = |p: &Path| {
        if let Ok(t) = std::fs::read_to_string(p) {
            if t.contains("onboardAccessibility:true") {
                let _ = std::fs::write(p, t.replace("onboardAccessibility:true", "onboardAccessibility:false"));
            }
        }
    };
    let opt = game_dir.join("options.txt");
    if opt.exists() {
        return fix(&opt);
    }
    let mut has_template = false;
    for t in option_templates(game_dir).iter().filter(|t| t.exists()) {
        has_template = true;
        fix(t);
    }
    if !has_template {
        let _ = std::fs::write(&opt, "onboardAccessibility:false
");
    }
}

/// 「默认选项」类 Mod（YOSBR、Default Options、Forge 的 defaultconfigs）放 options.txt 模板的地方：
/// 新实例第一次启动时游戏照着它生成 options.txt
fn option_templates(game_dir: &Path) -> [PathBuf; 3] {
    [game_dir.join("config/yosbr/options.txt"), game_dir.join("config/defaultoptions/options.txt"), game_dir.join("defaultconfigs/options.txt")]
}

/// 无边框全屏：游戏自己的设置是全屏（游戏里按过 F11，或者别的启动器的「全屏」写进去的）就改回窗口，
/// 不然游戏一打开又进独占全屏。只改 fullscreen 这一行；options.txt 还没有时改模板
fn windowed_options(game_dir: &Path) {
    let fix = |p: &Path| {
        let Ok(t) = std::fs::read_to_string(p) else { return };
        if !t.lines().any(|l| l.trim_end() == "fullscreen:true") {
            return;
        }
        let out: String = t.split_inclusive('\n').map(|l| if l.trim_end() == "fullscreen:true" { l.replacen("true", "false", 1) } else { l.to_string() }).collect();
        let _ = std::fs::write(p, out);
    };
    let opt = game_dir.join("options.txt");
    if opt.exists() {
        return fix(&opt);
    }
    for t in option_templates(game_dir).iter().filter(|t| t.exists()) {
        fix(t);
    }
}

/// 新实例第一次启动：游戏还没写过语言（options.txt 不存在，或者里面没有 lang），就按系统语言写进去，
/// 中文系统打开就是中文；玩家在游戏里选过的不动。有「默认选项」类 Mod 的模板时写进模板
fn default_lang(game_dir: &Path, json: &serde_json::Value, code: Option<String>) {
    let Some(code) = code.filter(|c| c != "en_us") else { return };
    // 1.10 及以前语言代码是 zh_CN 这种写法
    let idx = json["assetIndex"]["id"].as_str().unwrap_or("");
    let old = idx == "legacy" || idx == "pre-1.6" || idx.strip_prefix("1.").and_then(|m| m.split('.').next()).and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m <= 10);
    let code = match code.split_once('_') {
        Some((l, c)) if old => format!("{l}_{}", c.to_uppercase()),
        _ => code,
    };
    let add = |p: &Path, create: bool| match std::fs::read_to_string(p) {
        Ok(t) => {
            if !t.lines().any(|l| l.starts_with("lang:")) {
                let sep = if t.is_empty() || t.ends_with('\n') { "" } else { "\n" };
                let _ = std::fs::write(p, format!("{t}{sep}lang:{code}\n"));
            }
        }
        Err(_) if create => {
            let _ = std::fs::create_dir_all(game_dir);
            let _ = std::fs::write(p, format!("lang:{code}\n"));
        }
        Err(_) => {}
    };
    let opt = game_dir.join("options.txt");
    if opt.exists() {
        return add(&opt, false);
    }
    let mut has_template = false;
    for t in option_templates(game_dir).iter().filter(|t| t.exists()) {
        has_template = true;
        add(t, false);
    }
    if !has_template {
        add(&opt, true);
    }
}

/// 系统语言换成 Minecraft 的语言代码（zh_cn、zh_tw、ja_jp…）。
/// 不少人用英文版 Windows、区域格式是中文：显示语言和区域格式里有一个是中文就用中文，都不是才按显示语言
pub fn system_lang() -> Option<String> {
    #[cfg(windows)]
    {
        extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
            fn LCIDToLocaleName(locale: u32, name: *mut u16, cch: i32, flags: u32) -> i32;
            fn GetUserDefaultLocaleName(name: *mut u16, cch: i32) -> i32;
        }
        let read = |f: &dyn Fn(&mut [u16; 85]) -> i32| {
            let mut buf = [0u16; 85];
            let n = f(&mut buf);
            (n > 1).then(|| String::from_utf16_lossy(&buf[..(n - 1) as usize])).and_then(|s| mc_lang(&s))
        };
        // SAFETY: 缓冲区是 LOCALE_NAME_MAX_LENGTH（85）个字符，系统只往里写、写的长度不超过它
        let ui = read(&|b| unsafe { LCIDToLocaleName(GetUserDefaultUILanguage() as u32, b.as_mut_ptr(), b.len() as i32, 0) });
        let fmt = read(&|b| unsafe { GetUserDefaultLocaleName(b.as_mut_ptr(), b.len() as i32) });
        return pick_lang(ui, fmt);
    }
    #[allow(unreachable_code)]
    std::env::var("LANG").ok().and_then(|l| mc_lang(l.split('.').next().unwrap_or("")))
}

fn pick_lang(ui: Option<String>, fmt: Option<String>) -> Option<String> {
    let zh = [&ui, &fmt].into_iter().flatten().find(|c| c.starts_with("zh_")).cloned();
    zh.or(ui).or(fmt)
}

/// zh-CN、zh-Hans-CN、zh-Hant-HK、en_US 这种 → zh_cn、zh_cn、zh_hk、en_us
fn mc_lang(s: &str) -> Option<String> {
    let parts: Vec<String> = s.split(['-', '_']).map(|p| p.to_ascii_lowercase()).collect();
    let lang = parts.first().filter(|l| (2..=3).contains(&l.len()))?.clone();
    let mut region = parts.iter().skip(1).find(|p| p.len() == 2).cloned();
    if lang == "zh" {
        // 游戏里中文只有 zh_cn、zh_tw、zh_hk：新加坡算简体，澳门算香港
        region = Some(match region.as_deref() {
            Some("tw") => "tw",
            Some("hk") | Some("mo") => "hk",
            None if parts.iter().any(|p| p == "hant") => "tw",
            _ => "cn",
        }
        .into());
    }
    let code = format!("{lang}_{}", region?);
    code.chars().all(|c| c.is_ascii_lowercase() || c == '_').then_some(code)
}

/// 直接进服务器：1.20 起用 --quickPlayMultiplayer，之前用 --server / --port
pub fn join_args(json: &serde_json::Value, addr: &str) -> Vec<String> {
    // world:<存档文件夹>：直接进单人世界（1.20 起的 --quickPlaySingleplayer；更老的版本做不到，只是正常启动）
    if let Some(folder) = addr.strip_prefix("world:") {
        let ok = json.get("arguments").and_then(|a| a.get("game")).is_some_and(|g| g.to_string().contains("quickPlaySingleplayer"));
        return if ok && !folder.is_empty() { vec!["--quickPlaySingleplayer".into(), folder.to_string()] } else { vec![] };
    }
    let quick = json.get("arguments").and_then(|a| a.get("game")).is_some_and(|g| g.to_string().contains("quickPlayMultiplayer"));
    if quick {
        return vec!["--quickPlayMultiplayer".into(), addr.to_string()];
    }
    // [ipv6]:port 或 host:port；没写端口就是 25565
    let (host, port) = match addr.rsplit_once(':') {
        Some((h, p)) if p.parse::<u16>().is_ok() && (!h.contains(':') || h.starts_with('[')) => (h.trim_start_matches('[').trim_end_matches(']').to_string(), p.to_string()),
        _ => (addr.trim_start_matches('[').trim_end_matches(']').to_string(), "25565".to_string()),
    };
    vec!["--server".into(), host, "--port".into(), port]
}

/// 日志里不能出现令牌：给界面和导出看的日志一律打码
pub fn redact(line: &str, token: &str) -> String {
    if token.len() > 8 && line.contains(token) {
        line.replace(token, "********")
    } else {
        line.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lang_codes() {
        assert_eq!(mc_lang("zh-CN").as_deref(), Some("zh_cn"));
        assert_eq!(mc_lang("zh-Hans-CN").as_deref(), Some("zh_cn"));
        assert_eq!(mc_lang("zh-Hant-HK").as_deref(), Some("zh_hk"));
        assert_eq!(mc_lang("zh-Hant").as_deref(), Some("zh_tw"));
        assert_eq!(mc_lang("zh-MO").as_deref(), Some("zh_hk"));
        assert_eq!(mc_lang("en_US").as_deref(), Some("en_us"));
        assert_eq!(mc_lang("ja-JP").as_deref(), Some("ja_jp"));
        assert_eq!(mc_lang("C"), None);
        // 英文版 Windows、区域格式中文：用中文
        assert_eq!(pick_lang(Some("en_us".into()), Some("zh_cn".into())).as_deref(), Some("zh_cn"));
        assert_eq!(pick_lang(Some("ja_jp".into()), Some("en_us".into())).as_deref(), Some("ja_jp"));
        assert_eq!(pick_lang(None, Some("de_de".into())).as_deref(), Some("de_de"));
    }

    /// 看这台电脑读出来是什么：cargo test system_lang_here -- --ignored --nocapture
    #[test]
    #[ignore]
    fn system_lang_here() {
        println!("system_lang = {:?}", system_lang());
    }

    #[test]
    fn writes_lang_once() {
        let d = std::env::temp_dir().join(format!("ls-lang-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let new = serde_json::json!({ "assetIndex": { "id": "17" } });
        let old = serde_json::json!({ "assetIndex": { "id": "1.8" } });
        // 还没有 options.txt：新建
        default_lang(&d, &new, Some("zh_cn".into()));
        assert_eq!(std::fs::read_to_string(d.join("options.txt")).unwrap(), "lang:zh_cn\n");
        // 游戏写过语言（玩家选了英文）：不动
        std::fs::write(d.join("options.txt"), "version:3955\nlang:en_us\n").unwrap();
        default_lang(&d, &new, Some("zh_cn".into()));
        assert!(std::fs::read_to_string(d.join("options.txt")).unwrap().ends_with("lang:en_us\n"));
        // 有 options.txt 但没写语言（比如只关了引导页）：补上；老版本是大写
        std::fs::write(d.join("options.txt"), "onboardAccessibility:false").unwrap();
        default_lang(&d, &old, Some("zh_cn".into()));
        assert_eq!(std::fs::read_to_string(d.join("options.txt")).unwrap(), "onboardAccessibility:false\nlang:zh_CN\n");
        // 英文系统：什么都不写
        let _ = std::fs::remove_file(d.join("options.txt"));
        default_lang(&d, &new, Some("en_us".into()));
        assert!(!d.join("options.txt").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn borderless_turns_off_exclusive_fullscreen() {
        let d = std::env::temp_dir().join(format!("ls-borderless-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        // 只改 fullscreen 这一行，别的行和 Windows 换行都原样留着
        std::fs::write(d.join("options.txt"), "version:4671\r\nfullscreen:true\r\nfullscreenResolution:3840x2160@160:24\r\nlang:zh_cn\r\n").unwrap();
        windowed_options(&d);
        assert_eq!(std::fs::read_to_string(d.join("options.txt")).unwrap(), "version:4671\r\nfullscreen:false\r\nfullscreenResolution:3840x2160@160:24\r\nlang:zh_cn\r\n");
        // 没有 options.txt、有模板：改模板
        std::fs::remove_file(d.join("options.txt")).unwrap();
        std::fs::create_dir_all(d.join("config/yosbr")).unwrap();
        std::fs::write(d.join("config/yosbr/options.txt"), "fullscreen:true").unwrap();
        windowed_options(&d);
        assert_eq!(std::fs::read_to_string(d.join("config/yosbr/options.txt")).unwrap(), "fullscreen:false");
        assert!(!d.join("options.txt").exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
