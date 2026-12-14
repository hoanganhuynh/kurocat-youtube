//! Local audio playback support. Only validated YouTube IDs reach a fixed bundled executable.
use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeTrack { video_id: String, title: String }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeAudio { url: String, title: String, duration: f64 }
fn valid_id(value: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
fn tools(app: &tauri::AppHandle) -> Result<(PathBuf,PathBuf),String> {
    let root = app.path().resource_dir().map_err(|_| "Audio playback tools were not found.")?.join("youtube-tools");
    #[cfg(windows)] let names=("yt-dlp.exe","deno.exe");
    #[cfg(all(not(windows),target_arch="aarch64"))] let names=("yt-dlp_macos","deno-arm64");
    #[cfg(all(not(windows),not(target_arch="aarch64")))] let names=("yt-dlp_macos","deno-x64");
    let paths=(root.join(names.0),root.join(names.1));
    if !paths.0.is_file() || !paths.1.is_file() { return Err("Playback tools are missing. Install the latest custom build.".into()); }
    Ok(paths)
}
fn run(app: &tauri::AppHandle, args: &[&str]) -> Result<Value,String> {
    let (binary,deno)=tools(app)?;
    let mut command=Command::new(binary);
    command.args(["--ignore-config","--no-cache-dir","--no-warnings","--no-progress","--socket-timeout","15","--retries","1","--extractor-retries","1","--js-runtimes"])
        .arg(format!("deno:{}",deno.to_string_lossy())).args(args)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)] {use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
    let mut child=command.spawn().map_err(|_|"Could not start the YouTube audio engine.")?;
    let mut stdout=child.stdout.take().ok_or("Could not read the YouTube response.")?;
    let mut stderr=child.stderr.take().ok_or("Could not read the YouTube response.")?;
    let out=std::thread::spawn(move ||{let mut data=Vec::new();let _=stdout.read_to_end(&mut data);data});
    let err=std::thread::spawn(move ||{let mut data=Vec::new();let _=stderr.read_to_end(&mut data);data});
    let deadline=Instant::now()+Duration::from_secs(120);
    let success=loop {
        match child.try_wait() {
            Ok(Some(status))=>break status.success(),
            Ok(None) if Instant::now()<deadline=>std::thread::sleep(Duration::from_millis(100)),
            _=>{let _=child.kill();let _=child.wait();return Err("YouTube took too long to respond. Please try again.".into());}
        }
    };
    let output=out.join().map_err(|_|"Could not read the YouTube response.")?;
    let error=err.join().unwrap_or_default();
    if !success {
        let text=String::from_utf8_lossy(&error).to_lowercase();
        return Err(if text.contains("private") || text.contains("sign in") || text.contains("bot") {
            "YouTube requires sign-in or verification for this link. Try another public link."
        } else {"Could not open this YouTube track or playlist. Check your connection or try another link."}.into());
    }
    serde_json::from_slice(&output).map_err(|_|"YouTube returned an invalid response.".into())
}
fn tracks(value: &Value) -> Vec<YouTubeTrack> {
    value.get("entries").and_then(Value::as_array).into_iter().flatten().filter_map(|entry| {
        let id=entry.get("id")?.as_str()?;
        if !valid_id(id,11,11) {return None;}
        let title=entry.get("title").and_then(Value::as_str).unwrap_or("YouTube");
        Some(YouTubeTrack{video_id:id.into(),title:title.chars().take(200).collect()})
    }).collect()
}
#[tauri::command]
pub async fn youtube_playlist(app: tauri::AppHandle, playlist_id: String) -> Result<Vec<YouTubeTrack>,String> {
    if !valid_id(&playlist_id,2,160) {return Err("Invalid playlist ID.".into());}
    tauri::async_runtime::spawn_blocking(move || {
        let url=format!("https://www.youtube.com/playlist?list={playlist_id}");
        let value=run(&app,&["--flat-playlist","--dump-single-json","--skip-download","--ignore-errors",&url])?;
        let result=tracks(&value);
        if result.is_empty(){Err("This playlist is empty, private or unavailable.".into())}else{Ok(result)}
    }).await.map_err(|_|"Could not open this playlist.".to_string())?
}
#[tauri::command]
pub async fn youtube_resolve(app: tauri::AppHandle, video_id: String) -> Result<YouTubeAudio,String> {
    if !valid_id(&video_id,11,11) {return Err("Invalid video ID.".into());}
    tauri::async_runtime::spawn_blocking(move || {
        let url=format!("https://www.youtube.com/watch?v={video_id}");
        let value=run(&app,&["--no-playlist","--dump-single-json","--skip-download","-f","bestaudio[ext=m4a]/bestaudio[ext=mp4]",&url])?;
        let stream=value.get("url").and_then(Value::as_str).ok_or("No compatible audio stream is available.")?;
        let host=stream.strip_prefix("https://").and_then(|v|v.split('/').next()).unwrap_or("");
        if !host.ends_with(".googlevideo.com") || host.contains('@') || host.contains(':') {return Err("YouTube returned an invalid audio URL.".into());}
        Ok(YouTubeAudio{url:stream.into(),title:value.get("title").and_then(Value::as_str).unwrap_or("YouTube").chars().take(200).collect(),duration:value.get("duration").and_then(Value::as_f64).unwrap_or(0.0)})
    }).await.map_err(|_|"Could not open this audio track.".to_string())?
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn rejects_urls_flags_and_non_youtube_ids(){for id in ["--exec", "https://x", "a; rm -rf /", "../test"] {assert!(!valid_id(id,11,11));}assert!(valid_id("dHUrwtLIScE",11,11));}
    #[test] fn playlist_skips_unavailable_or_invalid_entries(){let v=serde_json::json!({"entries":[null,{"id":"dHUrwtLIScE","title":"Test"},{"id":"https://evil"}]});assert_eq!(tracks(&v).len(),1);}
}
