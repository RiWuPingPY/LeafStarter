//! 分享码（12-13）：把一个实例变成一串码，朋友粘贴就能装出一样的实例，或者在同版本的实例里新建一组 Mod。
//! 省掉「导出整合包 → 发微信 → 下载 → 导入」。
//!
//! - 码：20 位 Crockford Base32（100 位随机数），显示成 `XXXXX-XXXXX-XXXXX-XXXXX`。码本身不上传：
//!   服务器上的位置是码的 SHA-256（`id`），加密密钥也从码派生，官网只存一段看不懂的密文，7 天后删掉
//! - 内容：清单（游戏版本、加载器、每个文件的 SHA-1 和来源）+ 可选的配置文件，打成 zip 后用
//!   ChaCha20-Poly1305 加密，放在官网 `/api/share/<id>`，上限 8 MB
//! - Mod、资源包、光影不上传：Modrinth 上认得的记版本 id，CurseForge 上认得的记文件 id，对方从官方下载、按 SHA-1 校验。
//!   网上下不到的（自己做的、改过的、作者关了第三方下载的）和对方没下成功的，用两种办法补：
//!   1. 同一个网络：直接从分享者的 LeafStarter 拿（局域网直传，用码派生的另一把密钥加密，只给这次分享里的文件）
//!   2. 不在一起：分享者存一个「补充包」或者直接把那几个文件用微信之类发过去，对方导入，SHA-1 对上才放进去

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{curseforge, modrinth};
use crate::base::net::{FileJob, Net};
use crate::base::task::TaskEntry;
use crate::sync::crypto;

/// 加密后的上限（和官网 Worker 一致）
pub const LIMIT: usize = 8 << 20;
pub const DAYS: u64 = 7;
const ALPH: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const MAGIC: &[u8; 4] = b"LSS1";
/// 配置文件里单个文件超过这么大就不带（缓存、贴图之类）
const EXTRA_FILE_MAX: u64 = 4 << 20;
/// 解压配置时最多写这么多（防 zip 炸弹）
const EXTRA_TOTAL_MAX: u64 = 96 << 20;

/// 按来源下载的文件夹
pub const KINDS: &[&str] = &["mods", "resourcepacks", "shaderpacks"];
/// 「配置文件」带哪些
pub const CONFIG_DIRS: &[&str] = &["config", "defaultconfigs", "kubejs", "scripts"];
/// 「游戏设置」：按键、画质、光影设置
pub const OPTION_FILES: &[&str] = &["options.txt", "optionsof.txt", "optionsshaders.txt"];
pub const SERVER_FILE: &str = "servers.dat";

/// 能直接运行的文件：配置里不带，解压时也不写
fn runnable(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    [".exe", ".dll", ".bat", ".cmd", ".ps1", ".vbs", ".jar", ".msi", ".scr", ".com", ".lnk", ".so", ".dylib", ".sh"].iter().any(|x| n.ends_with(x))
}

// ---------- 码 ----------

pub fn new_code() -> String {
    let mut out = String::with_capacity(20);
    let (mut acc, mut bits) = (0u32, 0);
    for x in crypto::random::<16>() {
        acc = (acc << 8) | x as u32;
        bits += 8;
        while bits >= 5 && out.len() < 20 {
            bits -= 5;
            out.push(ALPH[((acc >> bits) & 31) as usize] as char);
        }
        acc &= (1 << bits) - 1;
    }
    out
}

/// 一个字符：大小写都行，O 当 0、I 和 L 当 1（手抄时容易混）
fn norm(c: char) -> Option<char> {
    let c = match c.to_ascii_uppercase() {
        'O' => '0',
        'I' | 'L' => '1',
        x => x,
    };
    ALPH.contains(&(c as u8)).then_some(c)
}

fn norm_all(s: &str) -> Option<String> {
    let t: Vec<char> = s.chars().filter(|c| *c != '-').collect();
    if t.len() != 20 {
        return None;
    }
    t.into_iter().map(norm).collect()
}

/// 从一段文字里找出分享码：整条消息、链接、带不带横线都行。先认 5-5-5-5 的写法，再认连着写的 20 位
pub fn find_code(text: &str) -> Option<String> {
    let toks: Vec<&str> = text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-')).filter(|t| !t.is_empty()).collect();
    let grouped = |t: &str| {
        let parts: Vec<&str> = t.split('-').collect();
        parts.len() == 4 && parts.iter().all(|p| p.len() == 5)
    };
    toks.iter().filter(|t| grouped(t)).find_map(|t| norm_all(t)).or_else(|| toks.iter().filter(|t| !t.contains('-') && t.chars().any(|c| c.is_ascii_digit())).find_map(|t| norm_all(t)))
}

pub fn pretty(code: &str) -> String {
    code.as_bytes().chunks(5).map(|c| String::from_utf8_lossy(c).into_owned()).collect::<Vec<_>>().join("-")
}

fn derive(label: &str, code: &str) -> [u8; 32] {
    Sha256::new().chain_update(label.as_bytes()).chain_update(b"\n").chain_update(code.as_bytes()).finalize().into()
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// 服务器上的位置（码的哈希，服务器拿不到码本身）
pub fn id_of(code: &str) -> String {
    hex(&derive("leafstarter-share-id", code)[..16])
}

fn key_of(code: &str) -> [u8; 32] {
    derive("leafstarter-share-key", code)
}

/// 局域网直传用的另一把密钥
pub fn lan_key(code: &str) -> [u8; 32] {
    derive("leafstarter-share-lan", code)
}

// ---------- 清单 ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Entry {
    /// 相对游戏目录：mods/x.jar、resourcepacks/x.zip、shaderpacks/x.zip
    pub path: String,
    pub sha1: String,
    pub size: u64,
    /// Modrinth 版本 id
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mr: Option<String>,
    /// CurseForge 文件 id
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cf: Option<u64>,
}

impl Entry {
    pub fn name(&self) -> &str {
        self.path.rsplit('/').next().unwrap_or(&self.path)
    }
    pub fn online(&self) -> bool {
        self.mr.is_some() || self.cf.is_some()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Lan {
    pub hosts: Vec<String>,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Manifest {
    pub v: u32,
    pub name: String,
    pub mc: String,
    /// 小写；原版为空
    #[serde(default)]
    pub loader: String,
    #[serde(default)]
    pub lv: String,
    pub files: Vec<Entry>,
    #[serde(default)]
    pub at: u64,
    #[serde(default)]
    pub exp: u64,
    /// 网上下不到的文件可以在同一个网络里直接从分享者那里拿
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lan: Option<Lan>,
}

fn sha1_ok(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Manifest {
    fn check(&self) -> Result<()> {
        if self.v != 1 {
            bail!("这个分享码来自更新版本的 LeafStarter，请先更新");
        }
        if self.mc.is_empty() || self.files.len() > 5000 {
            bail!("分享内容不完整");
        }
        for f in &self.files {
            let (kind, name) = f.path.split_once('/').context("分享内容不完整")?;
            if !KINDS.contains(&kind) || !sha1_ok(&f.sha1) {
                bail!("分享内容不完整");
            }
            super::install::safe_name(name)?;
        }
        Ok(())
    }
}

// ---------- 打包、加密 ----------

/// 明文：zip（share.json + extra/<相对路径>）
pub fn pack(m: &Manifest, extras: &[(String, PathBuf)]) -> Result<Vec<u8>> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    z.start_file("share.json", opt)?;
    z.write_all(&serde_json::to_vec(m)?)?;
    for (rel, p) in extras {
        z.start_file(format!("extra/{rel}"), opt)?;
        z.write_all(&std::fs::read(p).with_context(|| format!("读不了 {}", p.display()))?)?;
    }
    Ok(z.finish()?.into_inner())
}

pub fn seal(code: &str, plain: &[u8]) -> Vec<u8> {
    let mut out = MAGIC.to_vec();
    out.extend(crypto::seal(&key_of(code), "leafstarter-share", plain));
    out
}

pub fn open(code: &str, blob: &[u8]) -> Result<Vec<u8>> {
    if blob.len() < 4 || &blob[..4] != MAGIC {
        bail!("分享内容已损坏");
    }
    crypto::open(&key_of(code), "leafstarter-share", &blob[4..]).map_err(|_| anyhow::anyhow!("分享码不正确或内容已损坏"))
}

fn zip_of(plain: &[u8]) -> Result<zip::ZipArchive<std::io::Cursor<&[u8]>>> {
    zip::ZipArchive::new(std::io::Cursor::new(plain)).context("分享内容已损坏")
}

pub fn manifest(plain: &[u8]) -> Result<Manifest> {
    let mut z = zip_of(plain)?;
    let mut s = vec![];
    z.by_name("share.json").context("分享内容已损坏")?.take(8 << 20).read_to_end(&mut s)?;
    let m: Manifest = serde_json::from_slice(&s).context("分享内容已损坏")?;
    m.check()?;
    Ok(m)
}

/// 配置文件放到哪：只许这几个顶层目录 / 文件，不许跑出去，不写能运行的文件
fn extra_target(gd: &Path, rel: &str) -> Option<PathBuf> {
    let top = rel.split('/').next()?;
    let ok = CONFIG_DIRS.contains(&top) && rel.contains('/') || OPTION_FILES.contains(&rel) || rel == SERVER_FILE;
    if !ok || runnable(rel) {
        return None;
    }
    crate::sync::store::safe_join(gd, rel).ok()
}

/// 带的配置文件个数
pub fn extra_count(plain: &[u8]) -> usize {
    zip_of(plain).map(|z| z.file_names().filter(|n| n.starts_with("extra/") && !n.ends_with('/')).count()).unwrap_or(0)
}

/// 解压配置文件。`overwrite` 为假时已有的文件不动（加到已有实例里时，不改玩家自己的配置）。返回写了几个
pub fn extract_extras(plain: &[u8], gd: &Path, overwrite: bool) -> Result<usize> {
    let mut z = zip_of(plain)?;
    let (mut n, mut total) = (0, 0u64);
    for i in 0..z.len() {
        let mut f = z.by_index(i)?;
        let Some(rel) = f.name().strip_prefix("extra/").map(String::from) else { continue };
        if f.is_dir() {
            continue;
        }
        let Some(to) = extra_target(gd, &rel) else { continue };
        if !overwrite && to.exists() {
            continue;
        }
        total += f.size();
        if total > EXTRA_TOTAL_MAX {
            bail!("分享里的配置文件太大");
        }
        if let Some(p) = to.parent() {
            std::fs::create_dir_all(p)?;
        }
        let mut buf = vec![];
        (&mut f).take(EXTRA_TOTAL_MAX).read_to_end(&mut buf)?;
        std::fs::write(&to, buf).with_context(|| format!("写不了 {}", to.display()))?;
        n += 1;
    }
    Ok(n)
}

/// 分享者这边：要带的配置文件（相对路径, 本机路径）和因为太大没带的个数
pub fn collect_extras(gd: &Path, config: bool, options: bool, servers: bool) -> (Vec<(String, PathBuf)>, usize) {
    let mut out = vec![];
    let mut skipped = 0;
    if config {
        for d in CONFIG_DIRS {
            let mut stack = vec![gd.join(d)];
            while let Some(dir) = stack.pop() {
                for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                    let p = e.path();
                    if p.is_dir() {
                        stack.push(p);
                        continue;
                    }
                    let Ok(rel) = p.strip_prefix(gd) else { continue };
                    let rel = rel.to_string_lossy().replace('\\', "/");
                    if runnable(&rel) || crate::sync::store::safe_join(gd, &rel).is_err() {
                        continue;
                    }
                    if p.metadata().map(|m| m.len()).unwrap_or(0) > EXTRA_FILE_MAX {
                        skipped += 1;
                        continue;
                    }
                    out.push((rel, p));
                }
            }
        }
    }
    let mut files: Vec<&str> = vec![];
    if options {
        files.extend(OPTION_FILES);
    }
    if servers {
        files.push(SERVER_FILE);
    }
    for f in files {
        let p = gd.join(f);
        if p.is_file() {
            out.push((f.to_string(), p));
        }
    }
    out.sort();
    (out, skipped)
}

// ---------- 分享者这边：认出每个文件的来源 ----------

#[derive(Debug, Clone)]
pub struct Found {
    pub entry: Entry,
    pub abs: PathBuf,
    /// 网上下不到（认不出，或者作者关了第三方下载）
    pub offline: bool,
}

/// 实例里要分享的文件：mods 里启用着的 .jar，资源包、光影的 .zip（`kinds` 选哪几类）
pub async fn scan(gd: &Path, kinds: &[&str]) -> Result<Vec<Found>> {
    let mut list: Vec<(String, PathBuf)> = vec![];
    for k in kinds {
        let ext = if *k == "mods" { ".jar" } else { ".zip" };
        for e in std::fs::read_dir(gd.join(k)).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.to_lowercase().ends_with(ext) && e.path().is_file() {
                list.push((format!("{k}/{n}"), e.path()));
            }
        }
    }
    list.sort();
    let hashed = tokio::task::spawn_blocking(move || {
        list.into_iter().filter_map(|(rel, p)| Some((rel, crate::base::net::sha1_file(&p).ok()?, p.metadata().ok()?.len(), p))).collect::<Vec<_>>()
    })
    .await?;
    let mut out: Vec<Found> = hashed.into_iter().map(|(path, sha1, size, abs)| Found { entry: Entry { path, sha1, size, mr: None, cf: None }, abs, offline: true }).collect();
    // Modrinth：按 SHA-1 认
    let http = modrinth::client()?;
    let sha: Vec<String> = out.iter().map(|f| f.entry.sha1.clone()).collect();
    let mut found = HashMap::new();
    for chunk in sha.chunks(500) {
        found.extend(modrinth::by_hashes(&http, chunk).await.unwrap_or_default());
    }
    for f in out.iter_mut() {
        if let Some(v) = found.get(&f.entry.sha1).filter(|v| v.files.iter().any(|x| x.sha1.eq_ignore_ascii_case(&f.entry.sha1))) {
            f.entry.mr = Some(v.id.clone());
            f.offline = false;
        }
    }
    // 剩下的去 CurseForge 按指纹认，再看作者让不让第三方下载
    let rest: Vec<usize> = (0..out.len()).filter(|&i| out[i].entry.mr.is_none()).collect();
    if !rest.is_empty() && curseforge::proxy().is_some() {
        let paths: Vec<PathBuf> = rest.iter().map(|&i| out[i].abs.clone()).collect();
        let fps: Vec<u32> = tokio::task::spawn_blocking(move || paths.iter().map(|p| std::fs::read(p).map(|b| curseforge::fingerprint(&b)).unwrap_or(0)).collect()).await?;
        if let Ok(hit) = curseforge::files_by_fingerprints(&fps).await {
            let ids: Vec<u64> = fps.iter().filter_map(|fp| hit.get(fp).map(|x| x.1)).collect();
            let urls = curseforge::file_urls(&ids).await.unwrap_or_default();
            for (k, &i) in rest.iter().enumerate() {
                if let Some((_, fid)) = hit.get(&fps[k]) {
                    out[i].entry.cf = Some(*fid);
                    out[i].offline = urls.get(fid).is_none_or(|u| u.1.is_empty());
                }
            }
        }
    }
    Ok(out)
}

// ---------- 官网 ----------

fn base() -> String {
    if cfg!(debug_assertions) {
        if let Ok(u) = std::env::var("LEAFSTARTER_SHARE_URL") {
            return u.trim_end_matches('/').to_string();
        }
    }
    crate::update::base_url()
}

fn http() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder().user_agent(concat!("LeafStarter/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(120)).build()?)
}

fn server_error(status: u16, body: &str) -> anyhow::Error {
    let msg = serde_json::from_str::<Value>(body).ok().and_then(|v| v["error"].as_str().map(String::from));
    match status {
        404 | 410 => anyhow::anyhow!("分享码不存在或已过期"),
        413 => anyhow::anyhow!("分享内容超过 8 MB"),
        429 => anyhow::anyhow!("操作太频繁，请稍后再试"),
        503 => anyhow::anyhow!("{}", msg.unwrap_or_else(|| "分享码服务暂时停用".into())),
        _ => anyhow::anyhow!("{}", msg.unwrap_or_else(|| format!("服务器返回 {status}"))),
    }
}

/// 上传，返回服务器定的过期时间（毫秒）
pub async fn upload(id: &str, blob: Vec<u8>, revoke: &str) -> Result<u64> {
    let r = http()?.put(format!("{}/api/share/{id}", base())).header("x-share-revoke", hex(&Sha256::digest(revoke.as_bytes()))).body(blob).send().await.context("连不上 LeafStarter 服务器")?;
    let status = r.status().as_u16();
    let body = r.text().await.unwrap_or_default();
    if status != 200 {
        return Err(server_error(status, &body));
    }
    Ok(serde_json::from_str::<Value>(&body).ok().and_then(|v| v["expires"].as_u64()).unwrap_or_else(|| crate::base::util::now_ms() + DAYS * 86_400_000))
}

pub async fn download(id: &str) -> Result<Vec<u8>> {
    let r = http()?.get(format!("{}/api/share/{id}", base())).send().await.context("连不上 LeafStarter 服务器")?;
    let status = r.status().as_u16();
    if status != 200 {
        let body = r.text().await.unwrap_or_default();
        return Err(server_error(status, &body));
    }
    let b = r.bytes().await?;
    if b.len() > LIMIT + 64 {
        bail!("分享内容已损坏");
    }
    Ok(b.to_vec())
}

/// 取消分享（服务器上删掉，码就失效了）
pub async fn revoke(id: &str, token: &str) -> Result<()> {
    let r = http()?.delete(format!("{}/api/share/{id}", base())).header("x-share-revoke", token).send().await.context("连不上 LeafStarter 服务器")?;
    match r.status().as_u16() {
        200 | 404 => Ok(()),
        s => Err(server_error(s, &r.text().await.unwrap_or_default())),
    }
}

// ---------- 局域网直传（对方那边） ----------

fn lan_http() -> Result<reqwest::Client> {
    // 局域网直连：不走系统代理
    Ok(reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(600)).build()?)
}

fn join_host(h: &str, port: u16) -> String {
    if h.contains(':') && !h.starts_with('[') {
        format!("[{h}]:{port}")
    } else {
        format!("{h}:{port}")
    }
}

/// 从分享者的 LeafStarter 拿一个文件，SHA-1 对上才算。`good` 记上次连通的地址
pub async fn lan_get(c: &reqwest::Client, lan: &Lan, code: &str, sha1: &str, good: &mut Option<String>) -> Result<Vec<u8>> {
    use crate::sync::lan::{frame, unframe};
    let key = lan_key(code);
    let body = crypto::seal(&key, "/share-get", &frame(&json!({ "sha1": sha1 }), &[]));
    let mut order: Vec<String> = good.iter().cloned().collect();
    order.extend(lan.hosts.iter().filter(|h| Some(*h) != good.as_ref()).cloned());
    let mut last = None;
    for h in order {
        let url = format!("http://{}/share-get", join_host(&h, lan.port));
        match c.post(&url).header("x-ls-share", id_of(code)).body(body.clone()).send().await {
            Ok(r) if r.status().is_success() => {
                let b = r.bytes().await?;
                *good = Some(h);
                let (v, data) = unframe(&crypto::open(&key, "/share-get", &b)?)?;
                if let Some(e) = v.get("error").and_then(Value::as_str) {
                    bail!("{e}");
                }
                let got = hex(&<sha1::Sha1 as sha1::Digest>::digest(&data));
                if !got.eq_ignore_ascii_case(sha1) {
                    bail!("收到的文件和分享时不一致");
                }
                return Ok(data);
            }
            Ok(r) if r.status().as_u16() == 403 => bail!("分享者已取消分享"),
            Ok(r) => last = Some(anyhow::anyhow!("对方返回 {}", r.status())),
            Err(e) => last = Some(e.into()),
        }
    }
    Err(last.unwrap_or_else(|| anyhow::anyhow!("没有地址")))
}

pub fn lan_client() -> Result<reqwest::Client> {
    lan_http()
}

// ---------- 对方那边：下载、补齐 ----------

/// 还没拿到的文件（记在实例里，概览上提示补齐）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pending {
    /// 分享的名字
    pub name: String,
    pub code: String,
    #[serde(default)]
    pub lan: Option<Lan>,
    /// 加在哪个 Mod 组里（新建实例时为空：就是实例自己的 mods）
    #[serde(default)]
    pub group: Option<String>,
    pub files: Vec<Entry>,
    pub at: u64,
}

fn pending_path(gd: &Path) -> PathBuf {
    gd.join("LeafStarter").join("share-pending.json")
}

pub fn load_pending(gd: &Path) -> Option<Pending> {
    serde_json::from_slice::<Pending>(&std::fs::read(pending_path(gd)).ok()?).ok().filter(|p| !p.files.is_empty())
}

pub fn save_pending(gd: &Path, p: &Pending) -> Result<()> {
    if p.files.is_empty() {
        let _ = std::fs::remove_file(pending_path(gd));
        return Ok(());
    }
    crate::base::util::write_json(&pending_path(gd), &serde_json::to_value(p)?)
}

/// 文件该放哪：Mod 放进那一组现在所在的文件夹；资源包、光影放实例里
pub fn dest_of(gd: &Path, group: Option<&str>, rel: &str) -> Result<PathBuf> {
    let (kind, name) = rel.split_once('/').context("路径不对")?;
    let name = super::install::safe_name(name)?;
    if kind == "mods" {
        if let Some(g) = group {
            let gs = crate::game::modgroups::load(gd);
            if gs.groups.iter().any(|x| x.id == g) {
                return Ok(crate::game::modgroups::dir_of(gd, &gs, g).join(name));
            }
        }
    }
    if !KINDS.contains(&kind) {
        bail!("路径不对");
    }
    Ok(gd.join(kind).join(name))
}

fn write_new(to: &Path, data: &[u8]) -> Result<()> {
    if let Some(p) = to.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = to.with_extension("ls-part");
    std::fs::write(&tmp, data)?;
    crate::base::util::move_file(&tmp, to)?;
    Ok(())
}

/// 按清单把文件下到各自的位置：本机已经有的（同一个 SHA-1）直接链过来，Modrinth、CurseForge 的从官方下，
/// 下不到、校验不过的交回去（之后走局域网或者补充包）。`dest` 给出每个文件放哪；目标已经是同一个文件就跳过；
/// 目标存在但内容不同（玩家自己的同名文件）的不动，也算没拿到
pub async fn fetch(net: &Arc<Net>, files: &[Entry], dest: &(dyn Fn(&Entry) -> Result<PathBuf> + Sync), have: &HashMap<String, PathBuf>, task: &Arc<TaskEntry>) -> Result<Vec<Entry>> {
    let mut missing = vec![];
    let mut todo: Vec<(Entry, PathBuf)> = vec![];
    for f in files {
        let to = dest(f)?;
        if to.is_file() {
            if crate::base::net::sha1_file(&to).is_ok_and(|h| h.eq_ignore_ascii_case(&f.sha1)) {
                continue;
            }
            missing.push(f.clone());
            continue;
        }
        if let Some(p) = have.get(&f.sha1.to_lowercase()) {
            if let Some(parent) = to.parent() {
                std::fs::create_dir_all(parent)?;
            }
            if crate::game::modgroups::link_or_copy(p, &to).is_ok() {
                continue;
            }
        }
        todo.push((f.clone(), to));
    }
    task.stage(format!("查找 {} 个文件", todo.len()));
    let http = modrinth::client()?;
    let mr_ids: Vec<String> = todo.iter().filter_map(|(f, _)| f.mr.clone()).collect::<std::collections::HashSet<_>>().into_iter().collect();
    let mut mr_url: HashMap<String, String> = HashMap::new();
    for chunk in mr_ids.chunks(100) {
        for v in modrinth::versions_by_ids(&http, chunk).await.unwrap_or_default() {
            for x in &v.files {
                mr_url.insert(x.sha1.to_lowercase(), x.url.clone());
            }
        }
    }
    let cf_ids: Vec<u64> = todo.iter().filter(|(f, _)| f.mr.is_none()).filter_map(|(f, _)| f.cf).collect();
    let cf_url = if cf_ids.is_empty() || curseforge::proxy().is_none() { HashMap::new() } else { curseforge::file_urls(&cf_ids).await.unwrap_or_default() };
    let mut jobs = vec![];
    let mut job_entry: HashMap<PathBuf, Entry> = HashMap::new();
    for (f, to) in todo {
        let url = mr_url.get(&f.sha1.to_lowercase()).cloned().or_else(|| f.cf.and_then(|id| cf_url.get(&id)).map(|x| x.1.clone()).filter(|u| !u.is_empty()));
        match url {
            Some(url) => {
                job_entry.insert(to.clone(), f.clone());
                jobs.push(FileJob { url, path: to, sha1: Some(f.sha1.to_lowercase()), size: Some(f.size) });
            }
            None => missing.push(f),
        }
    }
    if !jobs.is_empty() {
        task.stage(format!("下载 {} 个文件", jobs.len()));
        task.reset_counters();
        for (j, _) in crate::game::install::download_each(net, &jobs, &task.prog).await? {
            let _ = std::fs::remove_file(&j.path);
            if let Some(e) = job_entry.remove(&j.path) {
                missing.push(e);
            }
        }
    }
    Ok(missing)
}

/// 网上没拿到的：在同一个网络里试着从分享者那里拿。返回还缺的
pub async fn fetch_lan(lan: &Lan, code: &str, files: Vec<Entry>, dest: &(dyn Fn(&Entry) -> Result<PathBuf> + Sync), task: Option<&Arc<TaskEntry>>) -> Vec<Entry> {
    let Ok(c) = lan_client() else { return files };
    let mut good = None;
    let mut left = vec![];
    let mut dead = false;
    for f in files {
        if dead {
            left.push(f);
            continue;
        }
        if let Some(t) = task {
            t.stage(format!("从分享者的电脑接收 {}", f.name()));
        }
        let r = async {
            let data = lan_get(&c, lan, code, &f.sha1, &mut good).await?;
            write_new(&dest(&f)?, &data)
        }
        .await;
        if r.is_err() {
            // 一个地址都连不上：后面的不用再试了
            dead = good.is_none();
            left.push(f);
        }
    }
    left
}

// ---------- 补充包 ----------
// 普通 zip：leafstarter-fill.json（清单）+ files/<SHA-1>（原样）。发过去以后对方导入，SHA-1 对上才放进去

pub const FILL_JSON: &str = "leafstarter-fill.json";

pub fn write_fill(out: &Path, name: &str, files: &[(Entry, PathBuf)]) -> Result<usize> {
    let tmp = out.with_extension("ls-part");
    let f = std::fs::File::create(&tmp).with_context(|| format!("写不了 {}", out.display()))?;
    let mut z = zip::ZipWriter::new(f);
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored).large_file(true);
    let mut list = vec![];
    for (e, p) in files {
        let data = std::fs::read(p).with_context(|| format!("找不到 {}", p.display()))?;
        if !hex(&<sha1::Sha1 as sha1::Digest>::digest(&data)).eq_ignore_ascii_case(&e.sha1) {
            bail!("「{}」在分享后被改过了，请重新生成分享码", e.name());
        }
        z.start_file(format!("files/{}", e.sha1.to_lowercase()), opt)?;
        z.write_all(&data)?;
        list.push(e.clone());
    }
    z.start_file(FILL_JSON, zip::write::SimpleFileOptions::default())?;
    z.write_all(&serde_json::to_vec(&json!({ "v": 1, "name": name, "files": list }))?)?;
    z.finish()?;
    crate::base::util::move_file(&tmp, out)?;
    Ok(list.len())
}

/// 用户选来的文件（补充包，或者直接是那几个 Mod、资源包）里，有哪些是还缺的：放进去，返回放了几个
pub fn apply_files(paths: &[PathBuf], pending: &mut Pending, gd: &Path) -> Result<usize> {
    let mut n = 0;
    let group = pending.group.clone();
    let take = |sha: &str, data: &[u8], pending: &mut Pending| -> Result<bool> {
        let Some(i) = pending.files.iter().position(|f| f.sha1.eq_ignore_ascii_case(sha)) else { return Ok(false) };
        let e = pending.files.remove(i);
        write_new(&dest_of(gd, group.as_deref(), &e.path)?, data)?;
        Ok(true)
    };
    for p in paths {
        let data = std::fs::read(p).with_context(|| format!("读不了 {}", p.display()))?;
        let sha = hex(&<sha1::Sha1 as sha1::Digest>::digest(&data));
        if take(&sha, &data, pending)? {
            n += 1;
            continue;
        }
        // 补充包：里面按 SHA-1 存着文件
        let Ok(mut z) = zip::ZipArchive::new(std::io::Cursor::new(&data[..])) else { continue };
        if z.by_name(FILL_JSON).is_err() {
            continue;
        }
        let names: Vec<String> = z.file_names().filter(|x| x.starts_with("files/")).map(String::from).collect();
        for name in names {
            let want = name.trim_start_matches("files/").to_string();
            if !pending.files.iter().any(|f| f.sha1.eq_ignore_ascii_case(&want)) {
                continue;
            }
            let mut buf = vec![];
            z.by_name(&name)?.take(2 << 30).read_to_end(&mut buf)?;
            let got = hex(&<sha1::Sha1 as sha1::Digest>::digest(&buf));
            if got.eq_ignore_ascii_case(&want) && take(&got, &buf, pending)? {
                n += 1;
            }
        }
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_round_trip() {
        let c = new_code();
        assert_eq!(c.len(), 20);
        assert!(c.chars().all(|x| ALPH.contains(&(x as u8))));
        assert_ne!(c, new_code());
        let p = pretty(&c);
        assert_eq!(p.len(), 23);
        // 整条消息、链接、小写、O/0 混用都认得
        assert_eq!(find_code(&format!("我分享了实例「测试」\n分享码：{p}\n7 天内有效")), Some(c.clone()));
        assert_eq!(find_code(&format!("https://leafstarter.pingyi.me/s#{p}")), Some(c.clone()));
        assert_eq!(find_code(&format!("leafstarter://share/{}", p.to_lowercase())), Some(c.clone()));
        assert_eq!(find_code("K7QM2-XPAOD-FTHB3-WRN6C"), Some("K7QM2XPA0DFTHB3WRN6C".into()));
        assert_eq!(find_code("LeafStarterShareCode 是个名字"), None, "连着写的要带数字才认，免得把英文单词当成码");
        assert_eq!(find_code("K7QM2-XPA9D-FTHB3"), None);
        assert_ne!(id_of(&c), hex(&key_of(&c)[..16]), "位置和密钥不一样");
    }

    #[test]
    fn seal_pack_extract() {
        let base = std::env::temp_dir().join(format!("ls-share-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let gd = base.join("a");
        std::fs::create_dir_all(gd.join("config/sub")).unwrap();
        std::fs::write(gd.join("config/sub/x.json"), "{}").unwrap();
        std::fs::write(gd.join("config/evil.exe"), "MZ").unwrap();
        std::fs::write(gd.join("options.txt"), "fov:1").unwrap();
        std::fs::write(gd.join("servers.dat"), "s").unwrap();
        let (extras, skipped) = collect_extras(&gd, true, false, true);
        assert_eq!(skipped, 0);
        assert_eq!(extras.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["config/sub/x.json", "servers.dat"], "能运行的不带，没勾游戏设置不带 options");
        let m = Manifest { v: 1, name: "测试".into(), mc: "1.20.1".into(), loader: "fabric".into(), lv: "0.16.10".into(), files: vec![Entry { path: "mods/a.jar".into(), sha1: "a".repeat(40), size: 1, mr: Some("abc".into()), cf: None }], at: 1, exp: 2, lan: None };
        let code = new_code();
        let blob = seal(&code, &pack(&m, &extras).unwrap());
        assert!(open(&new_code(), &blob).is_err(), "别的码解不开");
        let plain = open(&code, &blob).unwrap();
        let back = manifest(&plain).unwrap();
        assert_eq!(back.files, m.files);
        assert_eq!(extra_count(&plain), 2);
        let b = base.join("b");
        std::fs::create_dir_all(&b).unwrap();
        std::fs::write(b.join("servers.dat"), "mine").unwrap();
        assert_eq!(extract_extras(&plain, &b, false).unwrap(), 1, "已有的不覆盖");
        assert_eq!(std::fs::read_to_string(b.join("servers.dat")).unwrap(), "mine");
        assert!(b.join("config/sub/x.json").is_file());
        assert_eq!(extract_extras(&plain, &b, true).unwrap(), 2);
        assert_eq!(std::fs::read_to_string(b.join("servers.dat")).unwrap(), "s");
        // 清单里路径跑出去的不认
        let bad = Manifest { files: vec![Entry { path: "mods/../x.jar".into(), ..m.files[0].clone() }], ..m.clone() };
        assert!(manifest(&pack(&bad, &[]).unwrap()).is_err());
        let bad = Manifest { files: vec![Entry { path: "saves/x.jar".into(), ..m.files[0].clone() }], ..m.clone() };
        assert!(manifest(&pack(&bad, &[]).unwrap()).is_err());
        // 补充包：SHA-1 对上才放
        let src = base.join("src.jar");
        std::fs::write(&src, b"jar-bytes").unwrap();
        let sha = hex(&<sha1::Sha1 as sha1::Digest>::digest(b"jar-bytes"));
        let e = Entry { path: "mods/mine.jar".into(), sha1: sha.clone(), size: 9, mr: None, cf: None };
        let fill = base.join("fill.zip");
        assert_eq!(write_fill(&fill, "测试", &[(e.clone(), src.clone())]).unwrap(), 1);
        let other = Entry { path: "mods/other.jar".into(), sha1: "b".repeat(40), size: 1, mr: None, cf: None };
        let mut p = Pending { name: "测试".into(), code: code.clone(), lan: None, group: None, files: vec![e.clone(), other.clone()], at: 0 };
        assert_eq!(apply_files(&[fill.clone()], &mut p, &b).unwrap(), 1);
        assert_eq!(std::fs::read(b.join("mods/mine.jar")).unwrap(), b"jar-bytes");
        assert_eq!(p.files, vec![other]);
        // 直接选那个文件本身也行
        let mut p2 = Pending { files: vec![e], ..p.clone() };
        let _ = std::fs::remove_file(b.join("mods/mine.jar"));
        assert_eq!(apply_files(&[src], &mut p2, &b).unwrap(), 1);
        assert!(p2.files.is_empty());
        let _ = std::fs::remove_dir_all(&base);
    }
}
