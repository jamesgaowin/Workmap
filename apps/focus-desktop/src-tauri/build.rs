fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    tauri_build::build();
    copy_webview2_loader();
}

fn copy_webview2_loader() {
    let Ok(target) = std::env::var("TARGET") else {
        return;
    };
    if !target.contains("windows") {
        return;
    }
    let Ok(manifest) = std::env::var("CARGO_MANIFEST_DIR") else {
        return;
    };
    let Ok(profile) = std::env::var("PROFILE") else {
        return;
    };
    let Ok(host) = std::env::var("HOST") else {
        return;
    };
    let manifest = std::path::PathBuf::from(manifest);
    let mut dest = manifest.join("target");
    if host != target {
        dest.push(&target);
    }
    dest.push(profile);
    if std::fs::create_dir_all(&dest).is_err() {
        return;
    }
    let src = manifest.join("windows/x64/WebView2Loader.dll");
    let _ = std::fs::copy(src, dest.join("WebView2Loader.dll"));
}
