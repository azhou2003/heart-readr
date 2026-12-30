//! Run the test executable inside a fresh, disposable installation.
use super::*;
use std::time::{Duration, Instant};
use tauri::ipc::InvokeResponseBody;
use tokio::time::timeout;

const START: Duration = Duration::from_secs(45);

// stderr is inherited by the test runner and continuously consumed by Actions.
async fn reap(worker: &mut Worker) {
    timeout(Duration::from_secs(10), worker.child.kill())
        .await
        .expect("worker termination timed out")
        .expect("could not kill and reap worker");
}

async fn missing(crlf: bool) {
    let label = if crlf { "CRLF" } else { "LF" };
    let dir = installation_root().unwrap();
    let root = dir.join(format!("History-{label}"));
    assert!(!root.exists());
    let start = Instant::now();
    let mut worker = Worker::spawn(true).unwrap();
    println!("{label} PID {:?}", worker.child.id());
    let check = timeout(START, async {
        let mut replies = vec![];
        for message in [
            json!({"action":"run","runToken":1,"root":root,"path":dir.join("nonexistent.mp4")}),
            json!({"action":"history","root":root}),
        ] {
            let reply = if crlf {
                // Only the CRLF control bypasses production's hard-coded LF.
                worker
                    .input
                    .lock()
                    .await
                    .write_all(format!("{message}\r\n").as_bytes())
                    .await
                    .map_err(|e| e.to_string())?;
                let line = worker
                    .output
                    .next_line()
                    .await
                    .map_err(|e| e.to_string())?
                    .ok_or("unexpected EOF")?;
                serde_json::from_str(&line).map_err(|e| e.to_string())?
            } else {
                worker.request(message, None, None).await?
            };
            println!("{label} {:?}: {reply}", start.elapsed());
            replies.push((reply, root.is_dir()));
        }
        Ok::<_, String>(replies)
    })
    .await;
    reap(&mut worker).await;
    let replies = check.expect("run/history deadline exceeded").unwrap();
    assert!(replies[0].1, "missing root before history");
    let error = replies[0].0["error"].as_str().unwrap();
    assert!(error.contains("nonexistent.mp4") && error.contains("No such file or directory"));
    assert_eq!(replies[1].0, json!({"result":[]}));
}

#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn first_run_lf() {
    missing(false).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn first_run_crlf() {
    missing(true).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn real_ocr() {
    let dir = installation_root().unwrap();
    let root = dir.join("History");
    assert!(!root.exists() && !dir.join("Models").exists());
    let request = json!({
        "action":"run", "runToken":1, "root":root, "path":dir.join("fixture.mov"),
        "size":[180,320], "interval":1, "preset":"standard", "checkpointMinutes":15,
        "showPreview":false,
        "regions":[{"id":"1","name":"Pulse","box":[45,106,140,160],"referenceTime":null}]
    });
    let start = Instant::now();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let progress = Channel::new(move |body| {
        if let InvokeResponseBody::Json(text) = body {
            println!("progress {:?}: {text}", start.elapsed());
            let _ = tx.send(text);
        }
        Ok(())
    });
    let mut worker = Worker::spawn(true).unwrap();
    println!("OCR PID {:?}", worker.child.id());
    let control = Mutex::new(RunControl {
        input: Some(worker.input.clone()),
        token: 1,
        ..RunControl::default()
    });
    let check = async {
        let run = worker.request(request, Some(&progress), Some(&control));
        tokio::pin!(run);
        let first = tokio::select! {
            biased;
            line = rx.recv() => line.ok_or("progress channel closed")?,
            result = &mut run => return Err(format!("finished before progress: {result:?}")),
            _ = tokio::time::sleep(START) => return Err("first progress timed out".into()),
        };
        let result = timeout(Duration::from_secs(360), run)
            .await
            .map_err(|_| "OCR completion timed out")??;
        Ok((first, worker_result(result)?))
    }
    .await;
    reap(&mut worker).await;
    let (first, result) = check.expect("real OCR failed");
    let update: Value = serde_json::from_str(&first).unwrap();
    assert_eq!(update["count"], 0);
    assert_eq!(update["total"], 7);
    assert!(root.is_dir() && dir.join("Models").is_dir());
    assert_eq!(result["complete"], true);
    let rows = result["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 7);
    let values: Vec<_> = rows.iter().map(|r| r["candidate"].as_str()).collect();
    println!("completed {:?}: {values:?}", start.elapsed());
    assert!(values.contains(&Some("123")) && values.contains(&Some("456")));
}
