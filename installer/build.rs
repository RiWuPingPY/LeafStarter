//! 编译前：把要装的东西（LS_PAYLOAD 指的 payload.br）放进 OUT_DIR 给 include_bytes!；
//! 生成带图标、清单、版本信息的资源文件。没给 LS_PAYLOAD 就是空的——编出来的是卸载程序
use std::env;
use std::fs;
use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-env-changed=LS_PAYLOAD");
    println!("cargo:rerun-if-env-changed=LS_VERSION");
    println!("cargo:rerun-if-changed=setup.manifest");
    println!("cargo:rerun-if-changed=ui/setup.html");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let payload = env::var("LS_PAYLOAD").unwrap_or_default();
    let has_payload = !payload.is_empty();
    if has_payload {
        println!("cargo:rerun-if-changed={payload}");
        fs::copy(&payload, out.join("payload.br")).expect("LS_PAYLOAD 指的文件读不了");
    } else {
        fs::write(out.join("payload.br"), b"").unwrap();
    }

    let ver = env::var("LS_VERSION").unwrap_or_else(|_| "0.0.0".into());
    let nums: Vec<u32> = ver.split(['.', '-']).take(3).map(|x| x.parse().unwrap_or(0)).collect();
    let (a, b, c) = (nums.first().copied().unwrap_or(0), nums.get(1).copied().unwrap_or(0), nums.get(2).copied().unwrap_or(0));
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let icon = root.join("..").join("src-tauri").join("icons").join("icon.ico");
    let manifest = root.join("setup.manifest");
    let esc = |p: &PathBuf| p.to_string_lossy().replace('\\', "\\\\");
    let what = if has_payload { "LeafStarter 安装程序" } else { "LeafStarter 卸载程序" };
    let rc = format!(
        r#"#pragma code_page(65001)
#include <winres.h>
1 ICON "{icon}"
1 24 "{manifest}"
VS_VERSION_INFO VERSIONINFO
FILEVERSION {a},{b},{c},0
PRODUCTVERSION {a},{b},{c},0
FILEOS 0x40004
FILETYPE 0x1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "080404b0"
    BEGIN
      VALUE "CompanyName", "PingYi"
      VALUE "FileDescription", "{what}"
      VALUE "FileVersion", "{ver}"
      VALUE "ProductName", "LeafStarter"
      VALUE "ProductVersion", "{ver}"
      VALUE "LegalCopyright", "Copyright 2026 PingYi · Apache-2.0"
      VALUE "OriginalFilename", "{file}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x804, 1200
  END
END
"#,
        icon = esc(&icon),
        manifest = esc(&manifest),
        file = if has_payload { "LeafStarter-setup.exe" } else { "uninstall.exe" },
    );
    let rc_path = out.join("setup.rc");
    fs::write(&rc_path, rc).unwrap();
    embed_resource::compile(&rc_path, embed_resource::NONE).manifest_required().unwrap();
}
