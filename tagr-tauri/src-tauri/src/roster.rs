use std::process::Command;

/// Downloads a roster page from the desktop side, where the site's CORS rules don't apply.
#[tauri::command]
pub async fn fetch_roster_page(url: String) -> Result<String, String> {
    let url = url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://"))
        || url.contains(char::is_whitespace)
    {
        return Err("Enter a full roster link starting with https://".into());
    }
    tauri::async_runtime::spawn_blocking(move || download(&url))
        .await
        .map_err(|e| e.to_string())?
}

fn download(url: &str) -> Result<String, String> {
    let output = Command::new("/usr/bin/curl")
        .args([
            "--silent",
            "--show-error",
            "--location",
            "--fail",
            "--compressed",
            "--max-time",
            "20",
            "--max-filesize",
            "15000000",
            "--user-agent",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
            url,
        ])
        .output()
        .map_err(|e| format!("Could not start download: {e}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if detail.is_empty() {
            "Could not download that page.".into()
        } else {
            format!("Could not download that page ({detail}).")
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}
