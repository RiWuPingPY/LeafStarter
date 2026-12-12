//! 官方通知与风险应对（12-09）：官网发一份签过名的「通知单」，启动器照着做四类事——
//! 弹窗通知、要求先更新、停用某个功能、拦下有问题的插件 / 镜像 / Mod 文件。
//!
//! **红线：通知单只能让启动器少做事，不能让它多做事。** 它能弹一段文字、关掉功能、拒绝某样东西、
//! 在更新之前不让启动游戏；不能执行命令、不能下载或运行别的程序、不能改设置、不能自己打开网页、
//! 不能把用户的文件或信息发回去。以后加新的应对手段，也只能是「提醒」「关」「拦」这三种。
//!
//! - 地址：GET {官网}/api/notice/{频道}，回 `{ doc, sig }`。doc 是 JSON 文本，sig 是更新私钥对
//!   `LeafStarter notice\n{doc}` 的 ed25519 签名（公钥和自动更新共用）。签名不对就不认，官网被人冒充也发不了假通知
//! - 只认比手上这份新的（issued 更大），旧通知单重放不回来；认下的原样存进 `<数据目录>/notice/current.json`，断网照样生效
//! - 打开 5 秒后看一次，之后每 30 分钟一次
//! - 格式见 bulletin/README.md，发布用 scripts/notice.mjs

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, RwLock};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::plugin::sign;
use crate::state::AppState;
use crate::update::{cmp_version, VERSION};

const SIG_PREFIX: &str = "LeafStarter notice\n";

/// 能远程停用的功能：id → 界面上的名字。只能关，不能开
pub const FEATURES: &[(&str, &str)] = &[
    ("p2p", "P2P 联机"),
    ("lan", "局域网互传"),
    ("share", "分享码"),
    ("ai", "AI 助手"),
    ("mcp", "外部 AI 接入"),
    ("market", "插件市场"),
    ("plugins", "第三方插件"),
];

pub fn label(feature: &str) -> Option<&'static str> {
    FEATURES.iter().find(|(id, _)| *id == feature).map(|(_, n)| *n)
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Notice {
    pub id: String,
    /// info / warn / critical
    pub level: String,
    pub title: String,
    pub body: String,
    /// 「了解详情」之类的按钮：只收 https，用户点了才在浏览器里打开
    pub link: Option<Link>,
    /// 只给这个版本及以上的
    pub from: String,
    /// 只给低于这个版本的
    pub below: String,
    /// windows / android / linux / macos；空 = 都给
    pub os: Vec<String>,
    /// 显示时间段（毫秒时间戳）；0 = 不限
    pub start: u64,
    pub end: u64,
    /// 每次打开都提醒（关掉只管这一次）；默认关掉就不再弹
    pub repeat: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Link {
    pub label: String,
    pub url: String,
}

/// 要求更新：低于 below 的版本在更新前不能启动游戏
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Force {
    pub below: String,
    pub reason: String,
    pub os: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PluginBlock {
    pub id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct FileBlock {
    pub sha1: String,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct HostBlock {
    pub host: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Doc {
    /// 签发时间（毫秒）：只认比手上更大的
    pub issued: u64,
    pub notices: Vec<Notice>,
    pub update: Option<Force>,
    /// 停用的功能：id → 原因
    pub off: BTreeMap<String, String>,
    pub plugins: Vec<PluginBlock>,
    /// 有害的 Mod 文件（按 SHA-1）：在 mods 里发现就不启动
    pub files: Vec<FileBlock>,
    /// 出了问题的镜像站：不再从它下载
    pub hosts: Vec<HostBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Envelope {
    doc: String,
    sig: String,
}

static CUR: LazyLock<RwLock<Doc>> = LazyLock::new(Default::default);
/// 这次打开里关掉过的「每次都提醒」的通知
static SESSION_SEEN: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

fn cur() -> std::sync::RwLockReadGuard<'static, Doc> {
    CUR.read().unwrap()
}

fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("notice")
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn os() -> &'static str {
    if cfg!(target_os = "android") {
        "android"
    } else {
        std::env::consts::OS
    }
}

fn for_os(list: &[String]) -> bool {
    list.is_empty() || list.iter().any(|o| o.eq_ignore_ascii_case(os()))
}

fn clip(s: &str, n: usize) -> String {
    s.trim().chars().take(n).collect()
}

/// 收下之前整理一遍：不认识的功能、不是 https 的链接、格式不对的哈希一律丢掉，文字限长
fn sanitize(d: &mut Doc) {
    d.off.retain(|k, _| label(k).is_some());
    for why in d.off.values_mut() {
        *why = clip(why, 200);
    }
    d.notices.retain(|n| !n.id.trim().is_empty() && !(n.title.trim().is_empty() && n.body.trim().is_empty()));
    for n in &mut d.notices {
        n.title = clip(&n.title, 60);
        n.body = clip(&n.body, 2000);
        if !matches!(n.level.as_str(), "info" | "warn" | "critical") {
            n.level = "info".into();
        }
        let bad_link = n.link.as_ref().is_some_and(|l| !l.url.starts_with("https://") || l.url.len() > 500 || l.url.chars().any(|c| c.is_whitespace() || c == '"'));
        if bad_link {
            n.link = None;
        }
        if let Some(l) = &mut n.link {
            l.label = if l.label.trim().is_empty() { "了解详情".into() } else { clip(&l.label, 8) };
        }
    }
    if let Some(f) = &mut d.update {
        f.reason = clip(&f.reason, 300);
    }
    if d.update.as_ref().is_some_and(|f| f.below.trim().is_empty()) {
        d.update = None;
    }
    d.files.retain(|f| f.sha1.len() == 40 && f.sha1.chars().all(|c| c.is_ascii_hexdigit()));
    for f in &mut d.files {
        f.sha1 = f.sha1.to_ascii_lowercase();
    }
    d.hosts.retain(|h| !h.host.trim().is_empty() && !h.host.contains('/'));
    for h in &mut d.hosts {
        h.host = h.host.trim().trim_start_matches("*.").to_ascii_lowercase();
    }
}

fn open(e: &Envelope) -> Option<Doc> {
    let sig = sign::unb64(&e.sig)?;
    let msg = [SIG_PREFIX.as_bytes(), e.doc.as_bytes()].concat();
    if !crate::update::keys().iter().any(|k| sign::verify(k, &msg, &sig)) {
        return None;
    }
    let mut d: Doc = serde_json::from_str(&e.doc).ok()?;
    sanitize(&mut d);
    Some(d)
}

/// 打开时：先用上次存下的那份（断网也要生效），要在局域网、MCP 这些服务起来之前调
pub fn on_start(data_dir: &Path) {
    let saved = std::fs::read(dir(data_dir).join("current.json")).ok().and_then(|b| serde_json::from_slice::<Envelope>(&b).ok());
    if let Some(d) = saved.as_ref().and_then(open) {
        *CUR.write().unwrap() = d;
    }
}

/// 打开 5 秒后看一次，之后每 30 分钟一次。每次看完都把界面要的状态推一遍（定了时间段的通知到点就显示）
pub fn schedule(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        loop {
            if let Err(e) = fetch(&app).await {
                eprintln!("官方通知没拿到：{e:#}");
            }
            let _ = app.emit("notice-state", view(&app.state::<AppState>().data_dir));
            tokio::time::sleep(Duration::from_secs(30 * 60)).await;
        }
    });
}

async fn fetch(app: &AppHandle) -> Result<()> {
    let st = app.state::<AppState>();
    let channel = {
        let s = st.settings.lock().unwrap();
        if s.update_channel.is_empty() { "stable".to_string() } else { s.update_channel.clone() }
    };
    let url = format!("{}/api/notice/{channel}?v={VERSION}", crate::update::base_url());
    let v: Value = st.net.get_json_from(std::slice::from_ref(&url)).await.context("连不上官网")?;
    // 还没发过通知单：回的是 {}
    let Ok(e) = serde_json::from_value::<Envelope>(v) else { return Ok(()) };
    let Some(doc) = open(&e) else { bail!("通知单的签名不对，没有采用") };
    if doc.issued <= cur().issued {
        return Ok(());
    }
    let d = dir(&st.data_dir);
    std::fs::create_dir_all(&d)?;
    std::fs::write(d.join("current.json"), serde_json::to_vec(&e)?)?;
    let old = std::mem::replace(&mut *CUR.write().unwrap(), doc);
    stop_newly_off(app, &old).await;
    Ok(())
}

/// 刚被停用的功能、刚被拦下的插件：正在跑的也停掉（只停，不改用户的设置，解除后下次打开照旧）
async fn stop_newly_off(app: &AppHandle, old: &Doc) {
    let st = app.state::<AppState>();
    let newly = |f: &str| off(f).is_some() && !old.off.contains_key(f);
    if newly("lan") {
        st.lan_server.lock().unwrap().take();
    }
    if newly("mcp") || newly("ai") {
        st.mcp_server.lock().unwrap().take();
    }
    if newly("p2p") {
        crate::mp::easytier::stop_all();
    }
    let ids: Vec<String> = st.native.procs.lock().await.keys().cloned().collect();
    for id in ids {
        if off("plugins").is_some() || plugin_blocked(&id).is_some() {
            st.native.stop(&id).await;
        }
    }
}

// ---------- 各处来问 ----------

/// 这个功能停用了没有：停用了给原因（可能是空的）
pub fn off(feature: &str) -> Option<String> {
    cur().off.get(feature).cloned()
}

/// 用某个功能之前调：停用了就报错，错误文字直接给用户看
pub fn gate(feature: &str) -> Result<()> {
    if let Some(why) = off(feature) {
        let name = label(feature).unwrap_or(feature);
        if why.is_empty() {
            bail!("{name}暂时停用");
        }
        bail!("{name}暂时停用：{why}");
    }
    Ok(())
}

pub fn plugin_blocked(id: &str) -> Option<String> {
    cur().plugins.iter().find(|p| p.id == id).map(|p| if p.reason.is_empty() { "官方已停用这个插件".into() } else { p.reason.clone() })
}

fn host_of(url: &str) -> Option<String> {
    let rest = url.split_once("://")?.1;
    let host = rest.split(['/', '?', '#']).next()?.rsplit('@').next()?;
    let host = host.split(':').next()?.trim_end_matches('.');
    (!host.is_empty()).then(|| host.to_ascii_lowercase())
}

/// 这个地址（或镜像的根地址）所在的站点是不是被拦下了：本身或子域名都算
pub fn host_blocked(url: &str) -> bool {
    let Some(h) = host_of(url) else { return false };
    cur().hosts.iter().any(|b| h == b.host || h.ends_with(&format!(".{}", b.host)))
}

/// 要求更新而且这个版本没达到：返回要求。
/// 安全阀：更新服务器上根本没有更新的版本（通知单写错了），就不拦，免得谁都用不了
pub fn forced() -> Option<Force> {
    let f = cur().update.clone()?;
    if !for_os(&f.os) || cmp_version(VERSION, &f.below) != Ordering::Less {
        return None;
    }
    if crate::update::status().phase == "latest" {
        return None;
    }
    Some(f)
}

/// 启动游戏前：要求更新的没更新不让启动；mods 里有已知有害的文件不让启动。
/// 名单是空的时候什么都不算，不拖慢启动
pub fn check_game(data_dir: &Path, game_dir: &Path) -> Result<()> {
    if let Some(f) = forced() {
        if f.reason.is_empty() {
            bail!("需要更新到 {} 或更高版本才能启动游戏", f.below);
        }
        bail!("需要更新到 {} 或更高版本才能启动游戏：{}", f.below, f.reason);
    }
    let bad: HashMap<String, (String, String)> = cur().files.iter().map(|f| (f.sha1.clone(), (f.name.clone(), f.reason.clone()))).collect();
    if bad.is_empty() {
        return Ok(());
    }
    let hits = scan_mods(data_dir, &game_dir.join("mods"), &bad);
    if !hits.is_empty() {
        bail!("mods 文件夹里有已知有害的文件，已停止启动：{}。请删除后再启动", hits.join("、"));
    }
    Ok(())
}

/// 算 mods 里每个文件的 SHA-1 去对名单。算过的按「路径 + 大小 + 修改时间」记在 notice/hashes.json，下次不用重算
fn scan_mods(data_dir: &Path, mods: &Path, bad: &HashMap<String, (String, String)>) -> Vec<String> {
    let Ok(rd) = std::fs::read_dir(mods) else { return vec![] };
    let cache_file = dir(data_dir).join("hashes.json");
    let mut cache: HashMap<String, (u64, u64, String)> = std::fs::read(&cache_file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut changed = false;
    let mut hits = vec![];
    for e in rd.flatten() {
        let p = e.path();
        let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
        if !matches!(ext.as_str(), "jar" | "zip" | "litemod") {
            continue;
        }
        let Ok(md) = e.metadata() else { continue };
        if !md.is_file() {
            continue;
        }
        let size = md.len();
        let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
        let key = p.to_string_lossy().into_owned();
        let sha = match cache.get(&key) {
            Some((s, m, h)) if *s == size && *m == mtime => h.clone(),
            _ => {
                let Ok(h) = crate::base::net::sha1_file(&p) else { continue };
                let h = h.to_ascii_lowercase();
                cache.insert(key, (size, mtime, h.clone()));
                changed = true;
                h
            }
        };
        if let Some((name, why)) = bad.get(&sha) {
            let file = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let what = if name.is_empty() || *name == file { file } else { format!("{file}（{name}）") };
            hits.push(if why.is_empty() { what } else { format!("{what}：{why}") });
        }
    }
    if changed {
        if cache.len() > 20000 {
            cache.retain(|k, _| Path::new(k).exists());
        }
        let _ = std::fs::create_dir_all(dir(data_dir));
        let _ = std::fs::write(&cache_file, serde_json::to_vec(&cache).unwrap_or_default());
    }
    hits
}

// ---------- 给界面 ----------

fn applies(n: &Notice, now: u64) -> bool {
    for_os(&n.os)
        && (n.from.is_empty() || cmp_version(VERSION, &n.from) != Ordering::Less)
        && (n.below.is_empty() || cmp_version(VERSION, &n.below) == Ordering::Less)
        && (n.start == 0 || now >= n.start)
        && (n.end == 0 || now < n.end)
}

fn seen_file(data_dir: &Path) -> PathBuf {
    dir(data_dir).join("seen.json")
}

fn load_seen(data_dir: &Path) -> Vec<String> {
    std::fs::read(seen_file(data_dir)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// 界面要的：还没看过的通知、要求更新、停用了哪些功能
pub fn view(data_dir: &Path) -> Value {
    let seen = load_seen(data_dir);
    let session = SESSION_SEEN.lock().unwrap().clone();
    let now = now_ms();
    let d = cur();
    let notices: Vec<&Notice> = d.notices.iter().filter(|n| applies(n, now) && !seen.contains(&n.id) && !session.contains(&n.id)).collect();
    let off: Vec<Value> = d.off.iter().filter_map(|(k, why)| Some(json!({ "id": k, "name": label(k)?, "reason": why }))).collect();
    let forced = forced().map(|f| json!({ "below": f.below, "reason": f.reason, "current": VERSION }));
    json!({ "notices": notices, "forced": forced, "off": off })
}

/// 关掉一条通知：一般的记下来不再弹；「每次都提醒」的只管这一次
pub fn dismiss(data_dir: &Path, id: &str) -> Result<()> {
    let repeat = cur().notices.iter().any(|n| n.id == id && n.repeat);
    if repeat {
        SESSION_SEEN.lock().unwrap().insert(id.to_string());
        return Ok(());
    }
    let mut seen = load_seen(data_dir);
    if !seen.iter().any(|x| x == id) {
        seen.push(id.to_string());
    }
    let n = seen.len();
    if n > 300 {
        seen.drain(..n - 300);
    }
    std::fs::create_dir_all(dir(data_dir))?;
    std::fs::write(seen_file(data_dir), serde_json::to_vec(&seen)?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn envelope(key: &[u8], doc: &str) -> Envelope {
        let msg = [SIG_PREFIX.as_bytes(), doc.as_bytes()].concat();
        Envelope { doc: doc.into(), sig: sign::b64(&sign::sign(key, &msg).unwrap()) }
    }

    #[test]
    fn only_signed_docs_are_taken() {
        // 用不在 UPDATE_KEYS 里的钥匙签：不认
        let k = sign::new_key().unwrap();
        let e = envelope(&k, r#"{"issued":1,"off":{"p2p":"测试"}}"#);
        assert!(open(&e).is_none());
        // 改了正文、签名对不上：也不认
        let mut e2 = e.clone();
        e2.doc = r#"{"issued":2}"#.into();
        assert!(open(&e2).is_none());
    }

    #[test]
    fn sanitize_drops_what_it_does_not_know() {
        let mut d: Doc = serde_json::from_value(json!({
            "issued": 5,
            "off": { "p2p": "节点出问题", "rm-rf": "不认识的功能" },
            "notices": [
                { "id": "a", "title": "标题", "body": "正文", "link": { "url": "javascript:alert(1)" } },
                { "id": "b", "title": "t", "link": { "url": "https://leafstarter.pingyi.me/x", "label": "" }, "level": "boom" },
                { "id": "", "title": "没有 id 的不要" }
            ],
            "files": [{ "sha1": "ABCDEF0123456789ABCDEF0123456789ABCDEF01" }, { "sha1": "not-a-hash" }],
            "hosts": [{ "host": "*.Evil.Example" }, { "host": "https://x/y" }],
            "update": { "below": "" }
        }))
        .unwrap();
        sanitize(&mut d);
        assert_eq!(d.off.keys().collect::<Vec<_>>(), vec!["p2p"]);
        assert_eq!(d.notices.len(), 2);
        assert!(d.notices[0].link.is_none());
        assert_eq!(d.notices[1].link.as_ref().unwrap().label, "了解详情");
        assert_eq!(d.notices[1].level, "info");
        assert_eq!(d.files.len(), 1);
        assert_eq!(d.files[0].sha1, "abcdef0123456789abcdef0123456789abcdef01");
        assert_eq!(d.hosts.len(), 1);
        assert_eq!(d.hosts[0].host, "evil.example");
        assert!(d.update.is_none());
    }

    #[test]
    fn targeting_and_hosts() {
        let n = Notice { id: "x".into(), from: "0.0.1".into(), below: "999.0.0".into(), ..Default::default() };
        assert!(applies(&n, 10));
        let old_only = Notice { below: "0.0.1".into(), ..n.clone() };
        assert!(!applies(&old_only, 10));
        let later = Notice { start: 100, ..n.clone() };
        assert!(!applies(&later, 10) && applies(&later, 100));
        let other_os = Notice { os: vec!["nowhere".into()], ..n };
        assert!(!applies(&other_os, 10));
        assert_eq!(host_of("https://User@Mirror.Example.com:8443/a/b?c").as_deref(), Some("mirror.example.com"));
        assert_eq!(host_of(""), None);
    }

    #[test]
    fn scan_finds_bad_mods_and_caches() {
        let d = std::env::temp_dir().join(format!("ls-notice-{}", std::process::id()));
        let mods = d.join("game").join("mods");
        std::fs::create_dir_all(&mods).unwrap();
        std::fs::write(mods.join("good.jar"), b"good").unwrap();
        std::fs::write(mods.join("bad.jar"), b"bad").unwrap();
        std::fs::write(mods.join("bad.jar.disabled"), b"bad").unwrap();
        let bad_sha = crate::base::net::sha1_file(&mods.join("bad.jar")).unwrap().to_ascii_lowercase();
        let bad = HashMap::from([(bad_sha, ("Bad Mod".to_string(), "会偷账户".to_string()))]);
        let hits = scan_mods(&d, &mods, &bad);
        assert_eq!(hits, vec!["bad.jar（Bad Mod）：会偷账户".to_string()]);
        assert!(dir(&d).join("hashes.json").is_file());
        // 第二次走缓存，结果一样
        assert_eq!(scan_mods(&d, &mods, &bad), hits);
        let _ = std::fs::remove_dir_all(&d);
    }
}
