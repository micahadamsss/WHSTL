use std::path::Path;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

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
    match curl_download(url) {
        Ok(body) if !looks_blocked(&body) => Ok(body),
        Ok(_) | Err(_) => browser_download(url).or_else(|browser_error| {
            curl_download(url).map_err(|curl_error| {
                if browser_error.is_empty() {
                    curl_error
                } else {
                    format!("{curl_error} {browser_error}")
                }
            })
        }),
    }
}

fn curl_download(url: &str) -> Result<String, String> {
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

fn looks_blocked(body: &str) -> bool {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return true;
    }
    if trimmed.len() >= 4000 {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.contains("_incapsula_resource")
        || lower.contains("challenge")
        || lower.contains("captcha")
        || lower.contains("access denied")
        || trimmed.len() < 500
}

fn browser_download(url: &str) -> Result<String, String> {
    let browser = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ]
    .into_iter()
    .find(|path| Path::new(path).exists())
    .ok_or_else(|| "Could not download that page.".to_string())?;

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let profile = std::env::temp_dir().join(format!("tagr-roster-{stamp}"));
    let output = Command::new(browser)
        .args([
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--disable-extensions",
            "--disable-background-networking",
            "--disable-blink-features=AutomationControlled",
            &format!("--user-data-dir={}", profile.display()),
            "--virtual-time-budget=25000",
            "--dump-dom",
            url,
        ])
        .output()
        .map_err(|e| format!("Could not start download: {e}"))?;
    let _ = std::fs::remove_dir_all(&profile);
    if !output.status.success() {
        return Err("Could not download that page.".into());
    }
    let body = String::from_utf8_lossy(&output.stdout).into_owned();
    if looks_blocked(&body) || body.to_ascii_lowercase().contains("just a moment") {
        return Err("Could not download that page.".into());
    }
    Ok(body)
}
