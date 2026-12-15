use serde::Deserialize;
use std::time::Duration;

const LATEST: &str =
    "https://api.github.com/repos/james8464/Pseudocode-PrettyPrint/releases/latest";
const INVALID: &str = "Could not read the latest release.";
const OFFLINE: &str = "Could not reach GitHub. Try again later.";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
}

fn version(bytes: &[u8]) -> Result<String, String> {
    let release: Release = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    let value = release.tag_name.strip_prefix('v').ok_or(INVALID)?;
    let mut parts = value.split('.');
    for _ in 0..3 {
        let part = parts.next().ok_or(INVALID)?;
        if !part.bytes().all(|byte| byte.is_ascii_digit()) || part.parse::<u32>().is_err() {
            return Err(INVALID.into());
        }
    }
    if parts.next().is_some() {
        return Err(INVALID.into());
    }
    Ok(value.to_string())
}

#[tauri::command]
pub async fn check_updates() -> Result<String, String> {
    // only read public release metadata, never download or run an installer
    let client = reqwest::Client::builder()
        .user_agent("Pseudocode-PrettyPrint")
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| OFFLINE)?;
    let mut response = client.get(LATEST).send().await.map_err(|_| OFFLINE)?;
    if !response.status().is_success() {
        return Err(OFFLINE.into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| OFFLINE)? {
        if data.len() + chunk.len() > 1024 * 1024 {
            return Err(INVALID.into());
        }
        data.extend_from_slice(&chunk);
    }
    version(&data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accepts_stable_version_numbers() {
        assert_eq!(version(br#"{"tag_name":"v3.10.0"}"#).unwrap(), "3.10.0");
        for bad in ["v3.0", "v3..2", "v3.2.0.4", "v3.0.0-beta", "v3.0.0/foo"] {
            let data = serde_json::json!({"tag_name": bad});
            assert!(version(data.to_string().as_bytes()).is_err());
        }
    }
}
