//! Local audio playback support. Only validated YouTube IDs reach a fixed bundled executable.
use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;
use crate::youtube_data::{tracks, valid_id, YouTubeTrack};

static RESOLVE_GEN: AtomicU64 = AtomicU64::new(0);
static PREFETCH_GEN: AtomicU64 = AtomicU64::new(0);

#[cfg(unix)]
unsafe extern "C" {
    fn kill(pid: i32, sig: i32) -> i32;
}

fn terminate_child(child: &mut Child) {
    #[cfg(unix)]
    {
        let pid = child.id() as i32;
        if pid > 0 {
            // Kill the entire child process group (yt-dlp + deno helper) cleanly.
            unsafe {
                kill(-pid, 9);
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeAudio {
    url: String,
    title: String,
    duration: f64,
}

fn tools(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| "Audio playback tools were not found.")?
        .join("youtube-tools");
    #[cfg(windows)]
    let names = ("yt-dlp.exe", "deno.exe");
    #[cfg(all(not(windows), target_arch = "aarch64"))]
    let names = ("yt-dlp_macos", "deno-arm64");
    #[cfg(all(not(windows), not(target_arch = "aarch64")))]
    let names = ("yt-dlp_macos", "deno-x64");
    let paths = (root.join(names.0), root.join(names.1));
    if !paths.0.is_file() || !paths.1.is_file() {
        return Err("Playback tools are missing. Install the latest custom build.".into());
    }
    Ok(paths)
}

fn run(
    app: &tauri::AppHandle,
    args: &[&str],
    cancel_guard: Option<(&AtomicU64, u64)>,
) -> Result<Value, String> {
    let (binary, deno) = tools(app)?;
    let mut command = Command::new(binary);
    command
        .args([
            "--ignore-config",
            "--no-cache-dir",
            "--no-warnings",
            "--no-progress",
            "--socket-timeout",
            "15",
            "--retries",
            "1",
            "--extractor-retries",
            "1",
            "--js-runtimes",
        ])
        .arg(format!("deno:{}", deno.to_string_lossy()))
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|_| "Could not start the YouTube audio engine.")?;
    let mut stdout = child
        .stdout
        .take()
        .ok_or("Could not read the YouTube response.")?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or("Could not read the YouTube response.")?;
    let out = std::thread::spawn(move || {
        let mut data = Vec::new();
        let _ = stdout.read_to_end(&mut data);
        data
    });
    let err = std::thread::spawn(move || {
        let mut data = Vec::new();
        let _ = stderr.read_to_end(&mut data);
        data
    });
    let deadline = Instant::now() + Duration::from_secs(45);
    let success = loop {
        if let Some((gen_ref, expected)) = cancel_guard {
            if gen_ref.load(Ordering::Acquire) != expected {
                terminate_child(&mut child);
                return Err("Track selection changed.".into());
            }
        }
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
            _ => {
                terminate_child(&mut child);
                return Err("YouTube took too long to respond. Please try again.".into());
            }
        }
    };
    let output = out
        .join()
        .map_err(|_| "Could not read the YouTube response.")?;
    let error = err.join().unwrap_or_default();
    if !success {
        let raw_err = String::from_utf8_lossy(&error);
        eprintln!("[kurocat][youtube] yt-dlp failed: {raw_err}");
        let text = raw_err.to_lowercase();
        return Err(if text.contains("private")
            || text.contains("sign in")
            || text.contains("bot")
            || text.contains("confirm your age")
        {
            "YouTube requires sign-in or verification for this link. Try another public link."
        } else if text.contains("this playlist type is unviewable") {
            "Mix/Radio playlists need the full video+list link (watch?v=...&list=...) or a single video link."
        } else if text.contains("unavailable") || text.contains("has been removed") {
            "This YouTube video or playlist is unavailable or has been removed."
        } else if text.contains("429") || text.contains("too many requests") {
            "YouTube temporarily rate-limited requests. Wait a moment and try again."
        } else {
            "Could not open this YouTube track or playlist. Check your connection or try another link."
        }
        .into());
    }
    serde_json::from_slice(&output).map_err(|_| "YouTube returned an invalid response.".into())
}

#[tauri::command]
pub fn youtube_cancel_resolve() {
    RESOLVE_GEN.fetch_add(1, Ordering::AcqRel);
    PREFETCH_GEN.fetch_add(1, Ordering::AcqRel);
}

#[tauri::command]
pub async fn youtube_playlist(
    app: tauri::AppHandle,
    playlist_id: String,
    video_id: Option<String>,
) -> Result<Vec<YouTubeTrack>, String> {
    if !valid_id(&playlist_id, 2, 160) {
        return Err("Invalid playlist ID.".into());
    }
    if let Some(vid) = video_id.as_deref() {
        if !valid_id(vid, 11, 11) {
            return Err("Invalid video ID.".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let try_watch_playlist = |vid: &str| -> Result<Vec<YouTubeTrack>, String> {
            let url = format!("https://www.youtube.com/watch?v={vid}&list={playlist_id}");
            let value = run(
                &app,
                &[
                    "--yes-playlist",
                    "--flat-playlist",
                    "--dump-single-json",
                    "--skip-download",
                    "--ignore-errors",
                    &url,
                ],
                None,
            )?;
            let result = tracks(&value);
            if result.is_empty() {
                Err("This playlist is empty, private or unavailable.".into())
            } else {
                Ok(result)
            }
        };
        if let Some(vid) = video_id.as_deref().filter(|_| playlist_id.starts_with("RD")) {
            return try_watch_playlist(vid);
        }
        let url = format!("https://www.youtube.com/playlist?list={playlist_id}");
        match run(
            &app,
            &[
                "--flat-playlist",
                "--dump-single-json",
                "--skip-download",
                "--ignore-errors",
                &url,
            ],
            None,
        ) {
            Ok(value) => {
                let result = tracks(&value);
                if !result.is_empty() {
                    return Ok(result);
                }
                if let Some(vid) = video_id.as_deref() {
                    if let Ok(fallback) = try_watch_playlist(vid) {
                        return Ok(fallback);
                    }
                }
                Err("This playlist is empty, private or unavailable.".into())
            }
            Err(err) => {
                if let Some(vid) = video_id.as_deref() {
                    if let Ok(fallback) = try_watch_playlist(vid) {
                        return Ok(fallback);
                    }
                }
                Err(err)
            }
        }
    })
    .await
    .map_err(|_| "Could not open this playlist.".to_string())?
}

async fn resolve_with_guard(
    app: tauri::AppHandle,
    video_id: String,
    gen_ref: &'static AtomicU64,
    cancel_gen: u64,
) -> Result<YouTubeAudio, String> {
    if !valid_id(&video_id, 11, 11) {
        return Err("Invalid video ID.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let url = format!("https://www.youtube.com/watch?v={video_id}");
        let value = run(
            &app,
            &[
                "--no-playlist",
                "--dump-single-json",
                "--skip-download",
                "-f",
                "bestaudio[ext=m4a][protocol=https]/bestaudio[ext=mp4][protocol=https]/bestaudio[ext=m4a]/bestaudio[ext=mp4]",
                &url,
            ],
            Some((gen_ref, cancel_gen)),
        )?;
        let stream = value
            .get("url")
            .and_then(Value::as_str)
            .ok_or("No compatible audio stream is available.")?;
        let host = stream
            .strip_prefix("https://")
            .and_then(|v| v.split('/').next())
            .unwrap_or("");
        if !host.ends_with(".googlevideo.com") || host.contains('@') || host.contains(':') {
            return Err("YouTube returned an invalid audio URL.".into());
        }
        // YouTube TVHTML5 links include an `available_at` activation timestamp (~5s ahead);
        // requesting the stream before it activates returns HTTP 403 Forbidden.
        let available_at = value
            .get("available_at")
            .and_then(Value::as_f64)
            .or_else(|| {
                value
                    .pointer("/requested_downloads/0/available_at")
                    .and_then(Value::as_f64)
            });
        if let Some(target_secs) = available_at {
            let now_secs = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs_f64())
                .unwrap_or(0.0);
            let wait_secs = (target_secs - now_secs + 0.6).clamp(0.0, 15.0);
            if wait_secs > 0.05 {
                let until = Instant::now() + Duration::from_secs_f64(wait_secs);
                while Instant::now() < until {
                    if gen_ref.load(Ordering::Acquire) != cancel_gen {
                        return Err("Track selection changed.".into());
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
        }
        Ok(YouTubeAudio {
            url: stream.into(),
            title: value
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("YouTube")
                .chars()
                .take(200)
                .collect(),
            duration: value
                .get("duration")
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
        })
    })
    .await
    .map_err(|_| "Could not open this audio track.".to_string())?
}

#[tauri::command]
pub async fn youtube_resolve(
    app: tauri::AppHandle,
    video_id: String,
) -> Result<YouTubeAudio, String> {
    let cancel_gen = RESOLVE_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    resolve_with_guard(app, video_id, &RESOLVE_GEN, cancel_gen).await
}

#[tauri::command]
pub async fn youtube_prefetch(
    app: tauri::AppHandle,
    video_id: String,
) -> Result<YouTubeAudio, String> {
    let cancel_gen = PREFETCH_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    resolve_with_guard(app, video_id, &PREFETCH_GEN, cancel_gen).await
}
