mod clip_info;
mod commands;
mod delete;
mod media;
mod previews;
mod rename;
mod roster;
mod thumbnails;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            clip_info::clip_info,
            commands::scan_video_folder,
            delete::delete_clips,
            previews::clip_preview,
            previews::open_clip,
            previews::prepare_proxies,
            rename::rename_clips,
            roster::fetch_roster_page,
            thumbnails::clip_thumbnail
        ])
        .run(tauri::generate_context!())
        .expect("error while running TAGR spike");
}
