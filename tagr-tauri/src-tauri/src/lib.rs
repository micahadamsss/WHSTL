mod clip_info;
mod commands;
mod delete;
mod license;
mod media;
mod player;
mod previews;
mod rename;
mod roster;
mod thumbnails;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // A deleted clip can be undone until TAGR quits. The next launch drops anything left.
            let _ = delete::purge_undo_stash(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            clip_info::clip_info,
            commands::scan_video_folder,
            license::license_status,
            license::license_signup,
            license::license_login,
            license::license_logout,
            license::license_release_seat,
            license::license_checkout,
            license::license_refresh,
            license::team_create,
            license::team_invite,
            license::team_accept,
            license::team_save_preset,
            license::team_delete_preset,
            delete::delete_clips,
            delete::restore_deleted,
            delete::discard_deleted,
            delete::purge_undo_stash,
            previews::clip_preview,
            previews::clear_proxies,
            previews::open_clip,
            previews::plan_ready_clips,
            previews::proxy_partial_size,
            previews::read_proxy_chunk,
            previews::prepare_proxies,
            previews::focus_proxy,
            previews::set_proxy_cache_limit,
            previews::set_proxy_playback,
            player::player_adopt,
            player::player_sync_proxy,
            player::player_frame,
            player::player_open,
            player::player_preload,
            player::player_scrub_drag,
            player::player_seek,
            player::player_rate,
            player::player_muted,
            player::player_state,
            rename::rename_clips,
            roster::fetch_roster_page,
            thumbnails::clip_thumbnail
        ])
        .run(tauri::generate_context!())
        .expect("error while running TAGR spike");
}
