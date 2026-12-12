//! 导出成 Modrinth 整合包（.mrpack，ROADMAP 5.9）。
//! Modrinth 上认得的 Mod、资源包、光影只写下载地址（别人装的时候自己去 Modrinth 下，文件小、也合规），
//! 认不出的和勾选的配置、存档一起放进 overrides。带什么由导出面板上的选项决定（`Opts`）。

use std::io::Write;
use std::path::Path;

use anyhow::{Context, Result};
use serde_json::json;
use sha2::{Digest, Sha512};

use super::modrinth;

/// 导出面板上的选项
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Opts {
    /// config、defaultconfigs、kubejs、scripts
    pub config: bool,
    pub resourcepacks: bool,
    pub shaderpacks: bool,
    /// options.txt 等：按键、画质
    pub options: bool,
    pub servers: bool,
    /// 要带的存档（saves 下的文件夹名）
    pub worlds: Vec<String>,
}

impl Default for Opts {
    fn default() -> Self {
        Opts { config: true, resourcepacks: true, shaderpacks: true, options: true, servers: true, worlds: vec![] }
    }
}

pub struct Summary {
    pub linked: usize,
    pub bundled: usize,
}

#[allow(clippy::too_many_arguments)]
pub async fn export(gd: &Path, out: &Path, name: &str, version: &str, mc: &str, loader: Option<(&str, &str)>, opts: &Opts) -> Result<Summary> {
    let http = modrinth::client()?;
    // mods 里启用着的文件，勾了的资源包、光影（.zip；文件夹形式的原样打包）
    let mut mods: Vec<(String, std::path::PathBuf)> = vec![];
    let mut dirs: Vec<&str> = vec!["mods"];
    if opts.resourcepacks {
        dirs.push("resourcepacks");
    }
    if opts.shaderpacks {
        dirs.push("shaderpacks");
    }
    let mut folder_packs: Vec<String> = vec![];
    for d in &dirs {
        let ext = if *d == "mods" { "jar" } else { "zip" };
        for e in std::fs::read_dir(gd.join(d)).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case(ext)) {
                mods.push((d.to_string(), p));
            } else if p.is_dir() && *d != "mods" {
                folder_packs.push(format!("{d}/{}", e.file_name().to_string_lossy()));
            }
        }
    }
    let mut hashes = vec![];
    for (_, p) in &mods {
        hashes.push(crate::sync::store::sha1_file(p)?);
    }
    let known = modrinth::by_hashes(&http, &hashes).await.unwrap_or_default();
    let mut files = vec![];
    let mut bundle: Vec<(String, std::path::PathBuf)> = vec![];
    for ((d, p), h) in mods.iter().zip(&hashes) {
        let fname = p.file_name().unwrap().to_string_lossy().into_owned();
        match known.get(h).and_then(|v| v.files.iter().find(|f| &f.sha1 == h).cloned()) {
            Some(f) => {
                let bytes = std::fs::read(p)?;
                let sha512: String = Sha512::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
                files.push(json!({ "path": format!("{d}/{fname}"), "hashes": { "sha1": h, "sha512": sha512 }, "env": { "client": "required", "server": "required" }, "downloads": [f.url], "fileSize": bytes.len() }));
            }
            None => bundle.push((format!("{d}/{fname}"), p.clone())),
        }
    }
    let mut deps = json!({ "minecraft": mc });
    if let Some((l, v)) = loader {
        let key = match l.to_lowercase().as_str() {
            "fabric" => "fabric-loader",
            "quilt" => "quilt-loader",
            "forge" => "forge",
            "neoforge" => "neoforge",
            _ => "",
        };
        if !key.is_empty() {
            deps[key] = json!(v);
        }
    }
    let index = json!({ "formatVersion": 1, "game": "minecraft", "versionId": version, "name": name, "summary": "用 LeafStarter 导出", "files": files, "dependencies": deps });

    let tmp = out.with_extension("mrpack.ls-tmp");
    let f = std::fs::File::create(&tmp).with_context(|| format!("写不了 {}", out.display()))?;
    let mut z = zip::ZipWriter::new(f);
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    z.start_file("modrinth.index.json", opt)?;
    z.write_all(serde_json::to_string_pretty(&index)?.as_bytes())?;
    let mut add = |abs: &Path, rel: &str| -> Result<()> {
        z.start_file(format!("overrides/{rel}"), opt)?;
        z.write_all(&std::fs::read(abs)?)?;
        Ok(())
    };
    for (rel, p) in &bundle {
        add(p, rel)?;
    }
    let mut extra: Vec<String> = vec![];
    if opts.config {
        extra.extend(["config", "defaultconfigs", "kubejs", "scripts"].map(String::from));
    }
    if opts.options {
        extra.extend(["options.txt", "optionsof.txt", "optionsshaders.txt"].map(String::from));
    }
    if opts.servers {
        extra.push("servers.dat".into());
    }
    extra.extend(folder_packs);
    for w in &opts.worlds {
        crate::instance::check_name(w)?;
        extra.push(format!("saves/{w}"));
    }
    for item in &extra {
        let p = gd.join(item);
        if p.is_file() {
            add(&p, item)?;
        } else if p.is_dir() {
            let mut stack = vec![p.clone()];
            while let Some(d) = stack.pop() {
                for e in std::fs::read_dir(&d)?.flatten() {
                    let ep = e.path();
                    if ep.is_dir() {
                        stack.push(ep);
                    } else if ep.file_name().is_some_and(|n| n != "session.lock") {
                        let rel = ep.strip_prefix(gd).unwrap().to_string_lossy().replace('\\', "/");
                        add(&ep, &rel)?;
                    }
                }
            }
        }
    }
    z.finish()?;
    crate::base::util::move_file(&tmp, out)?;
    Ok(Summary { linked: files.len(), bundled: bundle.len() })
}
