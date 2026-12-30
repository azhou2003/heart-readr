#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(test, feature = "packaged"))]
mod packaged_worker;

use serde_json::{json, Value};
use std::{
    path::PathBuf,
    process::Stdio,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{oneshot, Mutex},
};

#[derive(Default)]
struct RunControl {
    input: Option<Arc<Mutex<ChildStdin>>>,
    token: u64,
    paused_at: Option<(u64, String)>,
    stopping: bool,
}

#[derive(Default)]
struct PreviewPlayback {
    request_id: u64,
    stop: Option<oneshot::Sender<()>>,
}

fn job_root(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(feature = "packaged") {
        return Ok(installation_root()?.join("History"));
    }
    if let Some(dir) = std::env::var_os("HEARTREADR_DATA_DIR") {
        return Ok(PathBuf::from(dir).join("jobs"));
    }
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("jobs"))
        .map_err(|err| err.to_string())
}

const REPOSITORY: &str = "https://github.com/azhou2003/heart-readr";
static RUN_TOKEN: AtomicU64 = AtomicU64::new(1);

fn project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn installation_root() -> Result<PathBuf, String> {
    let executable = std::env::current_exe().map_err(|err| err.to_string())?;
    #[cfg(target_os = "macos")]
    if let Some(bundle) = executable
        .ancestors()
        .find(|path| path.extension().is_some_and(|ext| ext == "app"))
    {
        return bundle
            .parent()
            .map(PathBuf::from)
            .ok_or_else(|| "Could not find the installation folder.".into());
    }
    executable
        .parent()
        .map(PathBuf::from)
        .ok_or_else(|| "Could not find the installation folder.".into())
}

struct Worker {
    child: Child,
    input: Arc<Mutex<ChildStdin>>,
    output: Lines<BufReader<ChildStdout>>,
}

impl Worker {
    fn spawn(persistent: bool) -> Result<Self, String> {
        let mut command = if cfg!(feature = "packaged") {
            let root = installation_root()?;
            let runtime = if cfg!(target_os = "macos") {
                std::env::current_exe()
                    .map_err(|err| err.to_string())?
                    .parent()
                    .and_then(std::path::Path::parent)
                    .ok_or("Could not find the app bundle contents.")?
                    .join("Resources/Runtime")
            } else {
                root.join("Runtime")
            };
            let python = if cfg!(windows) {
                runtime.join("python/python.exe")
            } else {
                runtime.join("python/bin/python3")
            };
            let mut command = Command::new(python);
            command
                .args(["-E", "-s", "-B", "-X", "utf8"])
                .arg(runtime.join("worker/main.py"))
                .env("PADDLE_PDX_CACHE_HOME", root.join("Models"));
            command
        } else {
            let root = project_root();
            let python = std::env::var_os("HEARTREADR_PADDLE_PYTHON")
                .map(PathBuf::from)
                .unwrap_or_else(|| {
                    root.join(".venv/paddle").join(if cfg!(windows) {
                        "Scripts/python.exe"
                    } else {
                        "bin/python"
                    })
                });
            let mut command = Command::new(python);
            command.arg(root.join("worker/main.py"));
            command
        };
        command
            .env("PYTHONUTF8", "1")
            .env("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true);
        if persistent {
            command.arg("--serve");
        }
        #[cfg(windows)]
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let mut child = command.spawn().map_err(|err| {
            if cfg!(feature = "packaged") {
                format!("Could not start the bundled Python worker. Reinstall the HeartReadr folder: {err}")
            } else {
                format!("Could not start the Python worker. Set up .venv/paddle or set HEARTREADR_PADDLE_PYTHON: {err}")
            }
        })?;
        let stdin = child.stdin.take().ok_or("Missing worker input pipe.")?;
        let stdout = child.stdout.take().ok_or("Missing worker output pipe.")?;
        Ok(Self {
            child,
            input: Arc::new(Mutex::new(stdin)),
            output: BufReader::new(stdout).lines(),
        })
    }

    async fn request(
        &mut self,
        request: Value,
        on_progress: Option<&Channel<Value>>,
        control: Option<&Mutex<RunControl>>,
    ) -> Result<Value, String> {
        send(&self.input, request).await?;
        while let Some(line) = self
            .output
            .next_line()
            .await
            .map_err(|err| err.to_string())?
        {
            let message: Value = serde_json::from_str(&line)
                .map_err(|err| format!("Invalid response from the Python worker: {err}"))?;
            if let Some(update) = message.get("progress") {
                if let Some(control) = control {
                    control.lock().await.paused_at = update["pause"]["sample"]
                        .as_u64()
                        .zip(update["pause"]["region"].as_str().map(str::to_owned));
                }
                if let Some(channel) = on_progress {
                    channel
                        .send(update.clone())
                        .map_err(|err| err.to_string())?;
                }
            } else if message.get("error").is_some() || message.get("result").is_some() {
                return Ok(message);
            } else {
                return Err("The Python worker sent an unrecognized message.".into());
            }
        }
        Err("The Python worker exited without returning a result.".into())
    }
}

async fn send(input: &Mutex<ChildStdin>, message: Value) -> Result<(), String> {
    input
        .lock()
        .await
        .write_all(format!("{message}\n").as_bytes())
        .await
        .map_err(|err| format!("Could not send a request to the Python worker: {err}"))
}

fn worker_result(mut message: Value) -> Result<Value, String> {
    match message["error"].as_str() {
        Some(error) => Err(error.to_string()),
        None => Ok(message["result"].take()),
    }
}

async fn worker(request: Value, on_progress: Option<&Channel<Value>>) -> Result<Value, String> {
    let mut worker = Worker::spawn(false)?;
    let result = worker_result(worker.request(request, on_progress, None).await?);
    let status = worker.child.wait().await.map_err(|err| err.to_string())?;
    if !status.success() && result.is_ok() {
        return Err(format!("The Python worker exited unexpectedly: {status}"));
    }
    result
}

#[tauri::command]
fn open_repository(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(REPOSITORY, None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn open_documentation(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("https://heartreadr.anjiezhou.dev", None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn open_app_folder(app: AppHandle) -> Result<(), String> {
    let folder = if cfg!(feature = "packaged") {
        installation_root()?
    } else if cfg!(debug_assertions) {
        project_root()
            .canonicalize()
            .map_err(|err| err.to_string())?
    } else {
        let executable = std::env::current_exe().map_err(|err| err.to_string())?;
        #[cfg(target_os = "macos")]
        if let Some(bundle) = executable
            .ancestors()
            .find(|path| path.extension().is_some_and(|ext| ext == "app"))
        {
            return app
                .opener()
                .reveal_item_in_dir(bundle)
                .map_err(|err| err.to_string());
        }
        installation_root()?
    };
    app.opener()
        .open_path(folder.to_string_lossy(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn inspect_video(path: String, on_progress: Channel<Value>) -> Result<Value, String> {
    worker(
        json!({"action": "inspect", "path": path}),
        Some(&on_progress),
    )
    .await
}

#[tauri::command]
async fn preview_frame(path: String, time: f64) -> Result<Value, String> {
    worker(
        json!({"action": "preview", "path": path, "time": time}),
        None,
    )
    .await
}

#[tauri::command]
async fn preview_thumbnails(path: String, times: Vec<f64>) -> Result<Value, String> {
    worker(
        json!({"action": "thumbnails", "path": path, "times": times}),
        None,
    )
    .await
}

#[tauri::command]
async fn play_preview(
    path: String,
    time: f64,
    request_id: u64,
    on_frame: Channel<Value>,
    playback: State<'_, Mutex<PreviewPlayback>>,
) -> Result<(), String> {
    let (stop, stopped) = oneshot::channel();
    {
        let mut playback = playback.lock().await;
        if request_id <= playback.request_id {
            return Ok(());
        }
        *playback = PreviewPlayback {
            request_id,
            stop: Some(stop),
        };
    }
    tokio::select! {
        result = worker(json!({"action": "play_preview", "path": path, "time": time}), Some(&on_frame)) => {
            result?;
            on_frame.send(Value::Null).map_err(|err| err.to_string())
        }
        _ = stopped => Ok(()),
    }
}

#[tauri::command]
async fn stop_preview(
    request_id: u64,
    playback: State<'_, Mutex<PreviewPlayback>>,
) -> Result<(), String> {
    let mut playback = playback.lock().await;
    if request_id >= playback.request_id {
        playback.request_id = request_id;
        if let Some(stop) = playback.stop.take() {
            let _ = stop.send(());
        }
    }
    Ok(())
}

#[tauri::command]
async fn run_ocr(
    mut request: Value,
    on_progress: Channel<Value>,
    app: AppHandle,
    session: State<'_, Mutex<Option<Worker>>>,
    control: State<'_, Mutex<RunControl>>,
) -> Result<Value, String> {
    if !request.is_object() {
        return Err("Invalid OCR settings.".into());
    }
    request["action"] = json!("run");
    request["root"] = json!(job_root(&app)?);
    let mut session = session.try_lock().map_err(|_| "Another run is active.")?;
    if session
        .as_mut()
        .is_some_and(|worker| !matches!(worker.child.try_wait(), Ok(None)))
    {
        session.take();
    }
    let mut worker = match session.take() {
        Some(worker) => worker,
        None => Worker::spawn(true)?,
    };
    let token = RUN_TOKEN.fetch_add(1, Ordering::Relaxed);
    request["runToken"] = json!(token);
    *control.lock().await = RunControl {
        input: Some(worker.input.clone()),
        token,
        ..RunControl::default()
    };
    let result = worker
        .request(request, Some(&on_progress), Some(&control))
        .await;
    *control.lock().await = RunControl::default();
    if result.is_ok() {
        *session = Some(worker);
    }
    result.and_then(worker_result)
}

#[tauri::command]
async fn correct_region(
    mut correction: Value,
    control: State<'_, Mutex<RunControl>>,
) -> Result<(), String> {
    let mut control = control.lock().await;
    if !correction.is_object() {
        return Err("Invalid OCR control request.".into());
    }
    if control.stopping {
        return Err("The run is already saving its checkpoint.".into());
    }
    let stop = correction["stop"].as_bool() == Some(true);
    if !stop {
        let target = correction["sample"]
            .as_u64()
            .zip(correction["region"].as_str());
        let paused = control
            .paused_at
            .as_ref()
            .map(|(sample, region)| (*sample, region.as_str()));
        if target.is_none() || paused != target {
            return Err("The run is no longer waiting for this correction.".into());
        }
    }
    let input = control
        .input
        .as_ref()
        .ok_or("The OCR worker is no longer running.")?;
    correction["runToken"] = json!(control.token);
    send(input, correction).await?;
    control.paused_at = None;
    control.stopping = stop;
    Ok(())
}

#[tauri::command]
async fn jobs(mut request: Value, app: AppHandle) -> Result<Value, String> {
    if !matches!(
        request["action"].as_str(),
        Some("history" | "job" | "delete" | "frame" | "review" | "export" | "import_csv")
    ) {
        return Err("Unknown job action.".into());
    }
    request["root"] = json!(job_root(&app)?);
    worker(request, None).await
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Mutex::new(None::<Worker>))
        .manage(Mutex::new(RunControl::default()))
        .manage(Mutex::new(PreviewPlayback::default()))
        .invoke_handler(tauri::generate_handler![
            open_repository,
            open_documentation,
            open_app_folder,
            inspect_video,
            preview_frame,
            preview_thumbnails,
            play_preview,
            stop_preview,
            run_ocr,
            correct_region,
            jobs
        ])
        .run(tauri::generate_context!())
        .expect("could not initialize HeartReadr");
}
