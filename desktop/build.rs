use std::{
    env, fs,
    path::Path,
    process::{Command, Output},
    time::SystemTime,
};

fn main() {
    // A dev build (`tauri dev`, which turns the `custom-protocol` feature off)
    // loads the UI from the Vite dev server. Every other build embeds the built
    // UI, so make sure it exists and is current before Tauri reads it.
    if !tauri_build::is_dev() {
        build_ui();
    }
    tauri_build::build()
}

/// What the UI build reads, relative to `client/`.
const UI_INPUTS: &[&str] = &[
    "src",
    "public",
    "index.html",
    "package.json",
    "package-lock.json",
    "vite.config.js",
    ".env.desktop",
];

/// Builds `client/dist-desktop` when it is missing or older than its sources,
/// installing the client's npm packages first when they are missing or out of
/// date. This is what lets a plain `cargo build` produce a working app.
fn build_ui() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR is set by cargo");
    let client = Path::new(&manifest_dir).join("..").join("client");
    let built = client.join("dist-desktop").join("index.html");

    for input in UI_INPUTS {
        println!("cargo:rerun-if-changed={}", client.join(input).display());
    }
    println!("cargo:rerun-if-changed={}", built.display());

    let sources = UI_INPUTS
        .iter()
        .filter_map(|input| newest(&client.join(input)))
        .max();
    if let (Some(built), Some(sources)) = (modified(&built), sources)
        && built >= sources
    {
        return;
    }

    let lock = modified(&client.join("package-lock.json"));
    let installed = modified(&client.join("node_modules").join(".package-lock.json"));
    if installed.is_none() || installed < lock {
        npm(&client, &["ci"]);
    }
    npm(&client, &["run", "build:desktop"]);

    // Date the result by the sources it was built from. Cargo reruns this script
    // when a watched file is newer than the script's last run, and a file
    // written during that run always is, which would recompile the app once
    // more on the next build for no reason.
    if let (Some(sources), Ok(file)) = (sources, fs::File::options().write(true).open(&built)) {
        let _ = file.set_modified(sources);
    }
}

fn npm(client: &Path, args: &[&str]) {
    let program = if cfg!(windows) { "npm.cmd" } else { "npm" };
    let command = format!("npm {}", args.join(" "));
    let output = Command::new(program)
        .args(args)
        .current_dir(client)
        .output();
    match output {
        Ok(Output { status, .. }) if status.success() => {}
        Ok(Output {
            status,
            stdout,
            stderr,
        }) => panic!(
            "`{command}` in {} failed ({status}):\n{}\n{}",
            client.display(),
            String::from_utf8_lossy(&stdout),
            String::from_utf8_lossy(&stderr),
        ),
        Err(error) => panic!(
            "could not run `{command}` to build the desktop UI: {error}\n\
             The desktop app embeds its UI, which is built with Node.js 18 or later \
             (https://nodejs.org/). Install it, make sure `npm` is on PATH, and build again."
        ),
    }
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

/// The latest modification time of a file, or of anything under a directory.
fn newest(path: &Path) -> Option<SystemTime> {
    let own = modified(path);
    let Ok(entries) = fs::read_dir(path) else {
        return own;
    };
    entries
        .flatten()
        .filter_map(|entry| newest(&entry.path()))
        .chain(own)
        .max()
}
