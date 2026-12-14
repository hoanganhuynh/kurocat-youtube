//! Pure validation and playlist mapping, shared by the native app and cross-platform tests.
use serde::Serialize;
use serde_json::Value;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeTrack { pub video_id: String, pub title: String }
pub fn valid_id(value: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
pub fn tracks(value: &Value) -> Vec<YouTubeTrack> {
    value.get("entries").and_then(Value::as_array).into_iter().flatten().filter_map(|entry| {
        let id=entry.get("id")?.as_str()?;
        if !valid_id(id,11,11) {return None;}
        let title=entry.get("title").and_then(Value::as_str).unwrap_or("YouTube");
        Some(YouTubeTrack{video_id:id.into(),title:title.chars().take(200).collect()})
    }).collect()
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn rejects_urls_flags_and_non_youtube_ids(){for id in ["--exec", "https://x", "a; rm -rf /", "../test"] {assert!(!valid_id(id,11,11));}assert!(valid_id("dHUrwtLIScE",11,11));}
    #[test] fn playlist_skips_unavailable_or_invalid_entries(){let v=serde_json::json!({"entries":[null,{"id":"dHUrwtLIScE","title":"Test"},{"id":"https://evil"}]});assert_eq!(tracks(&v).len(),1);}
}
