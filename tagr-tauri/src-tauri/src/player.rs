//! The picture in the TAGR window. Apple's player draws the camera file itself.
//! The webview keeps the bins, tags, and buttons, and tells this view where the picture sits.

use std::cell::{Cell, RefCell};
use std::sync::mpsc;

use objc2::rc::Retained;
use objc2::{define_class, msg_send, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSColor, NSView, NSWindow, NSWindowOrderingMode, NSWindowStyleMask,
};
use objc2_av_foundation::{AVPlayer, AVPlayerItem, AVPlayerItemStatus};
use objc2_av_kit::{AVPlayerView, AVPlayerViewControlsStyle};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_media::CMTime;
use objc2_foundation::{NSString, NSURL};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};

define_class!(
    #[unsafe(super(NSWindow))]
    #[thread_kind = MainThreadOnly]
    struct PictureWindow;

    impl PictureWindow {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            false
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main(&self) -> bool {
            false
        }
    }
);

/// The picture window must not take the keyboard. Typing in the filename field
/// has to survive a clip change, and a key window here would steal that caret.
fn picture_window(mtm: MainThreadMarker) -> Retained<NSWindow> {
    let overlay: Retained<PictureWindow> = unsafe {
        msg_send![
            PictureWindow::alloc(mtm),
            initWithContentRect: CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(10.0, 10.0)),
            styleMask: NSWindowStyleMask::Borderless,
            backing: NSBackingStoreType::Buffered,
            defer: false,
        ]
    };
    Retained::into_super(overlay)
}

thread_local! {
    static WANTED_MUTE: Cell<bool> = const { Cell::new(false) };
}

fn apply_mute() {
    let muted = WANTED_MUTE.with(|slot| slot.get());
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return;
        };
        unsafe { native.player.setMuted(muted) };
    });
}

struct NativePlayer {
    view: Retained<AVPlayerView>,
    /// A borderless window sitting on top of the webview. The webview's own layer
    /// covers anything added as a sibling, so the picture has to be its own window.
    overlay: Retained<NSWindow>,
    player: Retained<AVPlayer>,
    path: String,
    preload_path: String,
    preload: Option<Retained<AVPlayerItem>>,
}

thread_local! {
    static PLAYER: RefCell<Option<NativePlayer>> = const { RefCell::new(None) };
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerState {
    pub path: String,
    pub time: f64,
    pub duration: f64,
    pub playing: bool,
    pub ready: bool,
    pub failed: bool,
}

fn on_main<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let _ = tx.send(work());
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())
}

fn marker() -> Result<MainThreadMarker, String> {
    MainThreadMarker::new().ok_or_else(|| "The player has to run on the main thread.".into())
}

fn finite(seconds: f64) -> f64 {
    if seconds.is_finite() && seconds >= 0.0 {
        seconds
    } else {
        0.0
    }
}

fn item_for(path: &str, mtm: MainThreadMarker) -> Result<Retained<AVPlayerItem>, String> {
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    let item = unsafe { AVPlayerItem::playerItemWithURL(&url, mtm) };
    Ok(item)
}

fn ensure(window: &WebviewWindow) -> Result<(), String> {
    let already = PLAYER.with(|slot| slot.borrow().is_some());
    if already {
        return Ok(());
    }
    let mtm = marker()?;
    let handle = window.window_handle().map_err(|e| e.to_string())?;
    let RawWindowHandle::AppKit(appkit) = handle.as_raw() else {
        return Err("This player only runs in the macOS app.".into());
    };
    let webview = unsafe { &*(appkit.ns_view.as_ptr() as *const NSView) };
    let player = unsafe { AVPlayer::playerWithPlayerItem(None, mtm) };
    unsafe {
        player.setAutomaticallyWaitsToMinimizeStalling(false);
        player.setMuted(WANTED_MUTE.with(|slot| slot.get()));
    }
    let view = unsafe { AVPlayerView::init(mtm.alloc()) };
    unsafe {
        view.setPlayer(Some(&player));
        view.setControlsStyle(AVPlayerViewControlsStyle::None);
    }
    let overlay = picture_window(mtm);
    overlay.setTitle(&NSString::from_str("TAGR picture"));
    overlay.setOpaque(true);
    overlay.setBackgroundColor(Some(&NSColor::blackColor()));
    overlay.setHasShadow(false);
    overlay.setIgnoresMouseEvents(true);
    overlay.setAlphaValue(0.0);
    if let Some(content) = overlay.contentView() {
        content.addSubview(&view);
        view.setFrame(content.bounds());
    }
    if let Some(parent) = webview.window() {
        unsafe {
            parent.addChildWindow_ordered(&overlay, NSWindowOrderingMode::Above);
        }
    }
    attach_host(webview);
    PLAYER.with(|slot| {
        *slot.borrow_mut() = Some(NativePlayer {
            view,
            overlay,
            player,
            path: String::new(),
            preload_path: String::new(),
            preload: None,
        });
    });
    Ok(())
}

struct Host {
    webview: *const NSView,
}

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

fn attach_host(webview: &NSView) {
    HOST.with(|slot| {
        *slot.borrow_mut() = Some(Host {
            webview: webview as *const NSView,
        });
    });
}

fn apply_frame(x: f64, y: f64, width: f64, height: f64, visible: bool) {
    let host = HOST.with(|slot| slot.borrow().as_ref().map(|host| host.webview));
    let Some(webview_ptr) = host else {
        return;
    };
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return;
        };
        let webview = unsafe { &*webview_ptr };
        let Some(parent) = webview.window() else {
            return;
        };
        let mut local = CGRect::new(
            CGPoint::new(x, y),
            CGSize::new(width.max(0.0), height.max(0.0)),
        );
        // The page reports the picture from its top-left. This webview's coordinates
        // start at the bottom-left, so the vertical position has to be turned over.
        if !webview.isFlipped() {
            local.origin.y = webview.bounds().size.height - y - local.size.height;
        }
        let on_screen = parent.convertRectToScreen(webview.convertRect_toView(local, None));
        native.overlay.setFrame_display(on_screen, true);
        if let Some(content) = native.overlay.contentView() {
            native.view.setFrame(content.bounds());
        }
        let show = visible && width > 2.0 && height > 2.0;
        native.overlay.setAlphaValue(if show { 1.0 } else { 0.0 });
    });
}

fn read_state() -> PlayerState {
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return PlayerState {
                path: String::new(),
                time: 0.0,
                duration: 0.0,
                playing: false,
                ready: false,
                failed: false,
            };
        };
        let time = finite(unsafe { native.player.currentTime().seconds() });
        let rate = unsafe { native.player.rate() };
        let (duration, ready, failed) = match unsafe { native.player.currentItem() } {
            Some(item) => {
                let duration = finite(unsafe { item.duration().seconds() });
                let status = unsafe { item.status() };
                let failed = status == AVPlayerItemStatus::Failed;
                let ready = !failed && unsafe { native.view.isReadyForDisplay() };
                (duration, ready, failed)
            }
            None => (0.0, false, false),
        };
        PlayerState {
            path: native.path.clone(),
            time,
            duration,
            playing: rate > 0.05,
            ready,
            failed,
        }
    })
}

fn open_path(path: String) -> Result<(), String> {
    let mtm = marker()?;
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return Err("The player is not on screen.".into());
        };
        if native.path == path {
            let start = unsafe { CMTime::with_seconds(0.0, 600) };
            unsafe { native.player.seekToTime(start) };
            unsafe { native.player.pause() };
            return Ok(());
        }
        let item = if native.preload_path == path {
            native.preload_path.clear();
            native.preload.take()
        } else {
            None
        };
        let item = match item {
            Some(item) => item,
            None => item_for(&path, mtm)?,
        };
        unsafe {
            native.player.replaceCurrentItemWithPlayerItem(Some(&item));
            let start = CMTime::with_seconds(0.0, 600);
            native.player.seekToTime(start);
            native.player.pause();
        }
        native.path = path;
        Ok(())
    })
}

fn preload_path(path: String) -> Result<(), String> {
    let mtm = marker()?;
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return Ok(());
        };
        if native.preload_path == path || native.path == path {
            return Ok(());
        }
        native.preload = Some(item_for(&path, mtm)?);
        native.preload_path = path;
        Ok(())
    })
}

fn seek_to(seconds: f64, exact: bool) {
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return;
        };
        let time = unsafe { CMTime::with_seconds(seconds.max(0.0), 600) };
        unsafe {
            if exact {
                let zero = CMTime::with_seconds(0.0, 600);
                native
                    .player
                    .seekToTime_toleranceBefore_toleranceAfter(time, zero, zero);
            } else {
                native.player.seekToTime(time);
            }
        }
    });
}

fn set_rate(rate: f32) {
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return;
        };
        unsafe {
            if rate == 0.0 {
                native.player.pause();
            } else {
                native.player.setRate(rate);
            }
        }
    });
}

fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "The TAGR window is not open.".into())
}

#[tauri::command]
pub fn player_frame(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    let window = window(&app)?;
    on_main(&app, move || {
        ensure(&window)?;
        // ensure() captured the webview only inside that function. Re-read it.
        let handle = window.window_handle().map_err(|e| e.to_string())?;
        let RawWindowHandle::AppKit(appkit) = handle.as_raw() else {
            return Err("This player only runs in the macOS app.".into());
        };
        let webview = unsafe { &*(appkit.ns_view.as_ptr() as *const NSView) };
        attach_host(webview);
        apply_frame(x, y, width, height, visible);
        Ok(())
    })?
}

#[tauri::command]
pub fn player_open(app: AppHandle, path: String) -> Result<(), String> {
    let window = window(&app)?;
    on_main(&app, move || {
        ensure(&window)?;
        open_path(path)
    })?
}

#[tauri::command]
pub fn player_preload(app: AppHandle, path: String) -> Result<(), String> {
    let window = window(&app)?;
    on_main(&app, move || {
        ensure(&window)?;
        preload_path(path)
    })?
}

#[tauri::command]
pub fn player_seek(app: AppHandle, seconds: f64, exact: bool) -> Result<(), String> {
    on_main(&app, move || {
        seek_to(seconds, exact);
    })
}

#[tauri::command]
pub fn player_rate(app: AppHandle, rate: f32) -> Result<(), String> {
    on_main(&app, move || set_rate(rate))
}

#[tauri::command]
pub fn player_muted(app: AppHandle, muted: bool) -> Result<(), String> {
    on_main(&app, move || {
        WANTED_MUTE.with(|slot| slot.set(muted));
        apply_mute();
    })
}

#[tauri::command]
pub fn player_state(app: AppHandle) -> Result<PlayerState, String> {
    on_main(&app, read_state)
}
