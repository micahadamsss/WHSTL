//! The picture in the TAGR window. Apple's player draws the camera file. When proxy
//! playback is on and that clip's finished proxy exists, it swaps to the proxy
//! without jumping the playhead.
//! The webview keeps the bins, tags, and buttons, and tells this view where the picture sits.

use std::path::Path;

use std::cell::{Cell, RefCell};
use std::sync::mpsc;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, define_class, msg_send, sel, AnyThread, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSBackingStoreType, NSColor, NSCursor, NSEvent, NSTrackingArea,
    NSTrackingAreaOptions, NSView, NSWindow, NSWindowOrderingMode, NSWindowStyleMask,
    NSWindowTitleVisibility,
};
use objc2_av_foundation::{
    AVLayerVideoGravityResizeAspect, AVPlayer, AVPlayerItem, AVPlayerItemStatus, AVPlayerLayer,
};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_media::CMTime;
use objc2_foundation::{NSNotification, NSObject, NSString, NSURL};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::media;
use crate::previews;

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

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    struct FrameFollower;

    impl FrameFollower {
        #[unsafe(method(parentWindowChanged:))]
        fn parent_window_changed(&self, _note: &NSNotification) {
            begin_parent_follow();
        }

        #[unsafe(method(followTick:))]
        fn follow_tick(&self, _timer: &AnyObject) {
            follow_parent_window();
            if parent_follow_expired() {
                stop_parent_follow();
            }
        }
    }
);

define_class!(
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    struct PictureView;

    impl PictureView {
        /// The picture window never becomes key, so the first click has to count.
        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(mouseDownCanMoveWindow))]
        fn mouse_down_can_move_window(&self) -> bool {
            false
        }

        /// Cursor rectangles only apply in a key window, and this window never is one.
        /// The tracking area below is what actually changes the pointer.
        #[allow(deprecated)]
        #[unsafe(method(resetCursorRects))]
        fn reset_cursor_rects(&self) {
            let cursor = NSCursor::resizeLeftRightCursor();
            self.addCursorRect_cursor(self.bounds(), &cursor);
        }

        #[unsafe(method(updateTrackingAreas))]
        fn update_tracking_areas(&self) {
            let _: () = unsafe { msg_send![super(self), updateTrackingAreas] };
            if self.trackingAreas().count() > 0 {
                return;
            }
            let options = NSTrackingAreaOptions::MouseEnteredAndExited
                | NSTrackingAreaOptions::MouseMoved
                | NSTrackingAreaOptions::CursorUpdate
                | NSTrackingAreaOptions::ActiveAlways
                | NSTrackingAreaOptions::InVisibleRect
                | NSTrackingAreaOptions::EnabledDuringMouseDrag;
            let owner: &AnyObject = self;
            let area = unsafe {
                NSTrackingArea::initWithRect_options_owner_userInfo(
                    NSTrackingArea::alloc(),
                    self.bounds(),
                    options,
                    Some(owner),
                    None,
                )
            };
            self.addTrackingArea(&area);
        }

        #[unsafe(method(mouseEntered:))]
        fn mouse_entered(&self, _event: &NSEvent) {
            if picture_live() {
                show_scrub_cursor(false);
            }
        }

        #[unsafe(method(mouseMoved:))]
        fn mouse_moved(&self, _event: &NSEvent) {
            if !picture_live() {
                return;
            }
            let grabbing = PICTURE_DRAG.with(|slot| slot.get().moved);
            show_scrub_cursor(grabbing);
        }

        #[unsafe(method(cursorUpdate:))]
        fn cursor_update(&self, _event: &NSEvent) {
            if !picture_live() {
                NSCursor::arrowCursor().set();
                return;
            }
            let grabbing = PICTURE_DRAG.with(|slot| slot.get().moved);
            show_scrub_cursor(grabbing);
        }

        #[unsafe(method(mouseExited:))]
        fn mouse_exited(&self, _event: &NSEvent) {
            if !PICTURE_DRAG.with(|slot| slot.get().down) {
                NSCursor::arrowCursor().set();
            }
        }

        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, event: &NSEvent) {
            if picture_live() {
                picture_mouse_down(self, event);
            }
        }

        #[unsafe(method(mouseDragged:))]
        fn mouse_dragged(&self, event: &NSEvent) {
            if picture_live() {
                picture_mouse_dragged(self, event);
            }
        }

        #[unsafe(method(mouseUp:))]
        fn mouse_up(&self, event: &NSEvent) {
            if picture_live() {
                picture_mouse_up(self, event);
                show_scrub_cursor(false);
            } else {
                cancel_picture_drag();
                NSCursor::arrowCursor().set();
            }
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
    static WANTED_RATE: Cell<f32> = const { Cell::new(0.0) };
    /// True while a scrub is held down. A proxy that finishes then waits.
    static SCRUB_DRAG: Cell<bool> = const { Cell::new(false) };
    static PICTURE_DRAG: Cell<PictureDrag> = const { Cell::new(PictureDrag::EMPTY) };
    /// False while the picture is hidden or a window is covering it.
    static PICTURE_LIVE: Cell<bool> = const { Cell::new(false) };
    /// Page generation and frame number. A reload starts a new generation.
    static FRAME_GENERATION: Cell<u64> = const { Cell::new(0) };
    static FRAME_SEQ: Cell<u64> = const { Cell::new(0) };
    /// Last page rect from the webview. Reapplied while the parent window animates.
    static LAST_FRAME: Cell<Option<PageFrame>> = const { Cell::new(None) };
    static PARENT_FRAME: Cell<Option<(f64, f64, f64, f64)>> = const { Cell::new(None) };
    static FOLLOW_UNTIL: Cell<f64> = const { Cell::new(0.0) };
    static APP: RefCell<Option<AppHandle>> = const { RefCell::new(None) };
}

#[derive(Clone, Copy)]
struct PageFrame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
    clip_x: f64,
    clip_y: f64,
    clip_width: f64,
    clip_height: f64,
}

fn frame_is_stale(generation: Option<u64>, seq: Option<u64>) -> bool {
    let (Some(generation), Some(seq)) = (generation, seq) else {
        return false;
    };
    let current_generation = FRAME_GENERATION.with(|slot| slot.get());
    let current_seq = FRAME_SEQ.with(|slot| slot.get());
    if generation == current_generation && seq < current_seq {
        return true;
    }
    FRAME_GENERATION.with(|slot| slot.set(generation));
    FRAME_SEQ.with(|slot| slot.set(seq));
    false
}

fn intersect(a: CGRect, b: CGRect) -> CGRect {
    let x1 = a.origin.x.max(b.origin.x);
    let y1 = a.origin.y.max(b.origin.y);
    let x2 = (a.origin.x + a.size.width).min(b.origin.x + b.size.width);
    let y2 = (a.origin.y + a.size.height).min(b.origin.y + b.size.height);
    CGRect::new(
        CGPoint::new(x1, y1),
        CGSize::new((x2 - x1).max(0.0), (y2 - y1).max(0.0)),
    )
}

fn page_rect_on_screen(
    webview: &NSView,
    parent: &NSWindow,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> CGRect {
    let mut local = CGRect::new(
        CGPoint::new(x, y),
        CGSize::new(width.max(0.0), height.max(0.0)),
    );
    // The page reports the picture from the top of the content area, under the
    // title bar. This view fills the window and starts at the bottom-left, so
    // the vertical position is measured from the content area, not the title bar.
    let layout = parent.contentLayoutRect();
    if !webview.isFlipped() {
        local.origin.y = layout.origin.y + layout.size.height - y - local.size.height;
    } else {
        let titlebar = webview.bounds().size.height - layout.origin.y - layout.size.height;
        local.origin.y = y + titlebar;
    }
    parent.convertRectToScreen(webview.convertRect_toView(local, None))
}

fn picture_live() -> bool {
    PICTURE_LIVE.with(|flag| flag.get())
}

fn remember_app(app: &AppHandle) {
    APP.with(|slot| {
        *slot.borrow_mut() = Some(app.clone());
    });
}

fn emit_picture_click() {
    APP.with(|slot| {
        if let Some(app) = slot.borrow().as_ref() {
            let _ = app.emit("picture-click", ());
        }
    });
}

#[derive(Clone, Copy)]
struct PictureDrag {
    down: bool,
    moved: bool,
    start_x: f64,
    time: f64,
}

impl PictureDrag {
    const EMPTY: Self = Self {
        down: false,
        moved: false,
        start_x: 0.0,
        time: 0.0,
    };
}

/// The same left-right drag cursor the picture used before the native player,
/// and a closed hand while the drag is actually scrubbing.
#[allow(deprecated)]
fn show_scrub_cursor(grabbing: bool) {
    let cursor = if grabbing {
        NSCursor::closedHandCursor()
    } else {
        NSCursor::resizeLeftRightCursor()
    };
    cursor.set();
}

/// Far left of the picture is the start. Far right is the end of the duration.
fn scrub_seconds(x: f64, width: f64, duration: f64) -> f64 {
    if duration <= 0.0 || width <= 0.0 {
        return 0.0;
    }
    (x / width * duration).clamp(0.0, duration)
}

fn view_x(view: &NSView, event: &NSEvent) -> f64 {
    view.convertPoint_fromView(event.locationInWindow(), None).x
}

fn playback_span() -> (f64, f64) {
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return (0.0, 0.0);
        };
        let time = finite(unsafe { native.player.currentTime().seconds() });
        let duration = unsafe { native.player.currentItem() }
            .map(|item| finite(unsafe { item.duration().seconds() }))
            .unwrap_or(0.0);
        (time, duration)
    })
}

fn picture_time(view: &NSView, x: f64) -> f64 {
    let (_, duration) = playback_span();
    scrub_seconds(x, view.bounds().size.width, duration)
}

fn picture_mouse_down(view: &NSView, event: &NSEvent) {
    let (time, _) = playback_span();
    PICTURE_DRAG.with(|slot| {
        slot.set(PictureDrag {
            down: true,
            moved: false,
            start_x: view_x(view, event),
            time,
        })
    });
}

fn picture_mouse_dragged(view: &NSView, event: &NSEvent) {
    let mut drag = PICTURE_DRAG.with(|slot| slot.get());
    if !drag.down {
        return;
    }
    let x = view_x(view, event);
    if !drag.moved && (x - drag.start_x).abs() < 4.0 {
        return;
    }
    if !drag.moved {
        drag.moved = true;
        SCRUB_DRAG.with(|flag| flag.set(true));
        set_rate(0.0);
    }
    drag.time = picture_time(view, x);
    PICTURE_DRAG.with(|slot| slot.set(drag));
    show_scrub_cursor(true);
    seek_to(drag.time, false);
}

fn picture_mouse_up(view: &NSView, event: &NSEvent) {
    let drag = PICTURE_DRAG.with(|slot| {
        let drag = slot.get();
        slot.set(PictureDrag::EMPTY);
        drag
    });
    if !drag.down {
        return;
    }
    if !drag.moved {
        emit_picture_click();
        return;
    }
    let seconds = picture_time(view, view_x(view, event));
    seek_to(seconds, true);
    SCRUB_DRAG.with(|flag| flag.set(false));
    resume_deferred(Some(seconds));
}

fn cancel_picture_drag() {
    let drag = PICTURE_DRAG.with(|slot| {
        let drag = slot.get();
        slot.set(PictureDrag::EMPTY);
        drag
    });
    if drag.moved {
        SCRUB_DRAG.with(|flag| flag.set(false));
    }
}

fn wanted_rate() -> f32 {
    WANTED_RATE.with(|slot| slot.get())
}

fn set_wanted_rate(rate: f32) {
    WANTED_RATE.with(|slot| slot.set(rate));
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
    /// Plain view. AVPlayerView keeps a controls strip at the top even with controls hidden.
    view: Retained<NSView>,
    layer: Retained<AVPlayerLayer>,
    /// A borderless window sitting on top of the webview. The webview's own layer
    /// covers anything added as a sibling, so the picture has to be its own window.
    overlay: Retained<NSWindow>,
    player: Retained<AVPlayer>,
    /// Camera file. Tags, export, and the webview keep using this.
    path: String,
    /// File currently in the player. The camera file, or its finished proxy.
    media: String,
    using_proxy: bool,
    preload_source: String,
    preload_media: String,
    preload: Option<Retained<AVPlayerItem>>,
    /// Proxy player seeked to the current time, shown only once that seek lands.
    pending: Option<Retained<AVPlayer>>,
    /// Bumped so a seek that finishes after the clip changed cannot swap the picture.
    adopt_gen: u64,
    /// Proxy waiting for the scrub bar to be released.
    deferred: Option<(String, Option<f64>)>,
    /// Play/pause state to report while the picture is held for a swap.
    hold_playing: Option<bool>,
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
    /// The picture is the finished proxy, not the camera file.
    pub using_proxy: bool,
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
    let view: Retained<PictureView> = unsafe {
        msg_send![
            PictureView::alloc(mtm),
            initWithFrame: CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(10.0, 10.0)),
        ]
    };
    view.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    let layer = unsafe { AVPlayerLayer::playerLayerWithPlayer(Some(&player)) };
    if let Some(gravity) = unsafe { AVLayerVideoGravityResizeAspect } {
        unsafe { layer.setVideoGravity(gravity) };
    }
    view.setWantsLayer(true);
    view.setLayer(Some(&layer));
    let overlay = picture_window(mtm);
    // Borderless, or AppKit keeps a titlebar strip across the top of this child window.
    overlay.setStyleMask(NSWindowStyleMask::Borderless);
    overlay.setTitlebarAppearsTransparent(true);
    overlay.setTitleVisibility(NSWindowTitleVisibility::Hidden);
    overlay.setTitle(&NSString::from_str("TAGR picture"));
    overlay.setOpaque(true);
    overlay.setBackgroundColor(Some(&NSColor::blackColor()));
    overlay.setHasShadow(false);
    overlay.setMovable(false);
    overlay.setMovableByWindowBackground(false);
    // The picture itself receives the drag. Passing the mouse through only reached
    // a strip of the page that this window did not cover.
    overlay.setIgnoresMouseEvents(false);
    overlay.setAcceptsMouseMovedEvents(true);
    overlay.setAlphaValue(0.0);
    if let Some(content) = overlay.contentView() {
        content.addSubview(&view);
        view.setFrame(content.bounds());
        layer.setFrame(view.bounds());
    }
    if let Some(parent) = webview.window() {
        unsafe {
            parent.addChildWindow_ordered(&overlay, NSWindowOrderingMode::Above);
        }
        watch_parent_window(&parent);
    }
    attach_host(webview);
    let view = Retained::into_super(view);
    PLAYER.with(|slot| {
        *slot.borrow_mut() = Some(NativePlayer {
            view,
            layer,
            overlay,
            player,
            path: String::new(),
            media: String::new(),
            using_proxy: false,
            preload_source: String::new(),
            preload_media: String::new(),
            preload: None,
            pending: None,
            adopt_gen: 0,
            deferred: None,
            hold_playing: None,
        });
    });
    Ok(())
}

struct Host {
    webview: *const NSView,
}

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
    static FOLLOWER: RefCell<Option<Retained<FrameFollower>>> = const { RefCell::new(None) };
    static FOLLOW_TIMER: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

fn attach_host(webview: &NSView) {
    HOST.with(|slot| {
        *slot.borrow_mut() = Some(Host {
            webview: webview as *const NSView,
        });
    });
}

fn watch_parent_window(parent: &NSWindow) {
    if FOLLOWER.with(|slot| slot.borrow().is_some()) {
        return;
    }
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let follower: Retained<FrameFollower> = unsafe { msg_send![FrameFollower::alloc(mtm), init] };
    let center: Retained<AnyObject> = unsafe { msg_send![class!(NSNotificationCenter), defaultCenter] };
    let parent_obj: &AnyObject = unsafe { &*(parent as *const NSWindow as *const AnyObject) };
    let follower_obj: &AnyObject = unsafe { &*(&*follower as *const FrameFollower as *const AnyObject) };
    // Zoom and restore animate the parent. Child windows can lag until the
    // animation ends, so the picture is placed again on each parent frame change.
    for name in [
        "NSWindowDidResizeNotification",
        "NSWindowDidMoveNotification",
        "NSWindowDidUpdateNotification",
    ] {
        let notification = NSString::from_str(name);
        unsafe {
            let _: () = msg_send![
                &*center,
                addObserver: follower_obj,
                selector: sel!(parentWindowChanged:),
                name: &*notification,
                object: parent_obj,
            ];
        }
    }
    FOLLOWER.with(|slot| {
        *slot.borrow_mut() = Some(follower);
    });
}

fn now_seconds() -> f64 {
    let date: Retained<AnyObject> = unsafe { msg_send![class!(NSDate), date] };
    unsafe { msg_send![&*date, timeIntervalSinceReferenceDate] }
}

fn parent_follow_expired() -> bool {
    now_seconds() >= FOLLOW_UNTIL.with(|slot| slot.get())
}

fn stop_parent_follow() {
    FOLLOW_TIMER.with(|slot| {
        if let Some(timer) = slot.borrow_mut().take() {
            unsafe {
                let _: () = msg_send![&*timer, invalidate];
            }
        }
    });
}

fn begin_parent_follow() {
    FOLLOW_UNTIL.with(|slot| slot.set(now_seconds() + 1.0));
    follow_parent_window();
    let already = FOLLOW_TIMER.with(|slot| slot.borrow().is_some());
    if already {
        return;
    }
    let follower = FOLLOWER.with(|slot| slot.borrow().clone());
    let Some(follower) = follower else {
        return;
    };
    let follower_obj: &AnyObject = unsafe { &*(&*follower as *const FrameFollower as *const AnyObject) };
    let timer: Retained<AnyObject> = unsafe {
        msg_send![
            class!(NSTimer),
            scheduledTimerWithTimeInterval: 1.0 / 60.0,
            target: follower_obj,
            selector: sel!(followTick:),
            userInfo: None::<&AnyObject>,
            repeats: true,
        ]
    };
    FOLLOW_TIMER.with(|slot| {
        *slot.borrow_mut() = Some(timer);
    });
}

fn follow_parent_window() {
    let Some(frame) = LAST_FRAME.with(|slot| slot.get()) else {
        return;
    };
    let host = HOST.with(|slot| slot.borrow().as_ref().map(|host| host.webview));
    let Some(webview_ptr) = host else {
        return;
    };
    let webview = unsafe { &*webview_ptr };
    let Some(parent) = webview.window() else {
        return;
    };
    let current = parent.frame();
    let key = (
        current.origin.x,
        current.origin.y,
        current.size.width,
        current.size.height,
    );
    if PARENT_FRAME.with(|slot| slot.get()) == Some(key) {
        return;
    }
    apply_frame(
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        frame.visible,
        frame.clip_x,
        frame.clip_y,
        frame.clip_width,
        frame.clip_height,
        true,
    );
}

fn apply_frame(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
    clip_x: f64,
    clip_y: f64,
    clip_width: f64,
    clip_height: f64,
    display: bool,
) {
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
        let picture = page_rect_on_screen(webview, &parent, x, y, width, height);
        let clip = if clip_width > 2.0 && clip_height > 2.0 {
            page_rect_on_screen(webview, &parent, clip_x, clip_y, clip_width, clip_height)
        } else {
            picture
        };
        // The picture is its own window, so the panel cannot clip it. Keep the
        // window inside the stage and the app window, and shift the layer so the
        // visible part still matches the full picture.
        let mut on_screen = intersect(picture, clip);
        on_screen = intersect(on_screen, parent.frame());
        native.overlay.setFrame_display(on_screen, display);
        if native.overlay.contentView().is_some() {
            let offset_x = on_screen.origin.x - picture.origin.x;
            let offset_y = on_screen.origin.y - picture.origin.y;
            native.view.setFrame(CGRect::new(
                CGPoint::new(-offset_x, -offset_y),
                CGSize::new(picture.size.width.max(0.0), picture.size.height.max(0.0)),
            ));
            // The layer is hosted, so AppKit does not resize it with the view.
            native.layer.setFrame(native.view.bounds());
        }
        let show = visible && on_screen.size.width > 2.0 && on_screen.size.height > 2.0;
        native.overlay.setAlphaValue(if show { 1.0 } else { 0.0 });
        let parent_frame = parent.frame();
        PARENT_FRAME.with(|slot| {
            slot.set(Some((
                parent_frame.origin.x,
                parent_frame.origin.y,
                parent_frame.size.width,
                parent_frame.size.height,
            )));
        });
        // A transparent child window still sits above the page and keeps the
        // scrub cursor unless it stops taking the mouse.
        native.overlay.setIgnoresMouseEvents(!show);
        PICTURE_LIVE.with(|flag| flag.set(show));
        if !show {
            cancel_picture_drag();
            NSCursor::arrowCursor().set();
        }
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
                using_proxy: false,
            };
        };
        let time = finite(unsafe { native.player.currentTime().seconds() });
        let rate = unsafe { native.player.rate() };
        let playing = native.hold_playing.unwrap_or(false) || rate > 0.05;
        let (duration, ready, failed) = match unsafe { native.player.currentItem() } {
            Some(item) => {
                let duration = finite(unsafe { item.duration().seconds() });
                let status = unsafe { item.status() };
                let failed = status == AVPlayerItemStatus::Failed;
                let ready = !failed && unsafe { native.layer.isReadyForDisplay() };
                (duration, ready, failed)
            }
            None => (0.0, false, false),
        };
        PlayerState {
            path: native.path.clone(),
            time,
            duration,
            playing,
            ready,
            failed,
            using_proxy: native.using_proxy,
        }
    })
}

fn open_path(path: String) -> Result<(), String> {
    cancel_picture_drag();
    let mtm = marker()?;
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return Err("The player is not on screen.".into());
        };
        native.adopt_gen = native.adopt_gen.wrapping_add(1);
        native.pending = None;
        native.deferred = None;
        native.hold_playing = None;
        if native.path == path {
            set_wanted_rate(0.0);
            let start = unsafe { CMTime::with_seconds(0.0, 600) };
            unsafe { native.player.seekToTime(start) };
            unsafe { native.player.pause() };
            return Ok(());
        }
        set_wanted_rate(0.0);
        SCRUB_DRAG.with(|flag| flag.set(false));
        let preloaded = if native.preload_source == path {
            let media = std::mem::take(&mut native.preload_media);
            let item = native.preload.take();
            native.preload_source.clear();
            Some((item, media))
        } else {
            None
        };
        let (item, media) = match preloaded {
            Some((Some(item), media))
                if !media.is_empty()
                    && (media == path || previews::proxy_playback_enabled()) =>
            {
                (item, media)
            }
            _ => (item_for(&path, mtm)?, path.clone()),
        };
        unsafe {
            native.player.replaceCurrentItemWithPlayerItem(Some(&item));
            let start = CMTime::with_seconds(0.0, 600);
            native.player.seekToTime(start);
            native.player.pause();
        }
        native.using_proxy = media != path;
        native.media = media;
        native.path = path;
        Ok(())
    })
}

fn preload_media(source: String, media: String) -> Result<(), String> {
    let mtm = marker()?;
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return Ok(());
        };
        if native.preload_source == source || native.path == source {
            return Ok(());
        }
        native.preload = Some(item_for(&media, mtm)?);
        native.preload_source = source;
        native.preload_media = media;
        Ok(())
    })
}

/// Holds the current frame, seeks a second player to that time, then shows it.
fn begin_adopt(source: String, proxy: String, at: Option<f64>) {
    let Ok(mtm) = marker() else {
        return;
    };
    let Ok(item) = item_for(&proxy, mtm) else {
        return;
    };
    let staging = unsafe { AVPlayer::playerWithPlayerItem(Some(&item), mtm) };
    unsafe {
        staging.setAutomaticallyWaitsToMinimizeStalling(false);
        staging.setMuted(WANTED_MUTE.with(|slot| slot.get()));
    }
    let launch = PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return None;
        };
        if native.path != source || native.media == proxy {
            return None;
        }
        if SCRUB_DRAG.with(|flag| flag.get()) {
            native.deferred = Some((proxy.clone(), at));
            return None;
        }
        let time = at.unwrap_or_else(|| finite(unsafe { native.player.currentTime().seconds() }));
        native.hold_playing = Some(wanted_rate() > 0.05);
        // Keep this frame on screen while the proxy seeks to the same time.
        unsafe { native.player.pause() };
        native.adopt_gen = native.adopt_gen.wrapping_add(1);
        let gen = native.adopt_gen;
        native.pending = Some(staging.clone());
        native.deferred = None;
        Some((time, gen))
    });
    let Some((time, gen)) = launch else {
        return;
    };
    let when = unsafe { CMTime::with_seconds(time, 600) };
    let zero = unsafe { CMTime::with_seconds(0.0, 600) };
    let handler = RcBlock::new(move |finished: Bool| {
        finish_adopt(source.clone(), proxy.clone(), gen, finished.as_bool());
    });
    unsafe {
        staging.seekToTime_toleranceBefore_toleranceAfter_completionHandler(
            when, zero, zero, &handler,
        );
    }
}

fn apply_rate(player: &AVPlayer, rate: f32) {
    unsafe {
        if rate > 0.05 {
            player.setRate(rate);
        } else {
            player.pause();
        }
    }
}

fn finish_adopt(source: String, proxy: String, gen: u64, finished: bool) {
    let rate = wanted_rate();
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return;
        };
        if native.adopt_gen != gen || native.path != source {
            return;
        }
        let Some(staging) = native.pending.take() else {
            return;
        };
        let scrubbing = SCRUB_DRAG.with(|flag| flag.get());
        if !finished || scrubbing {
            native.hold_playing = None;
            if scrubbing {
                native.deferred = Some((proxy, None));
            } else {
                apply_rate(&native.player, rate);
            }
            return;
        }
        if let Some(item) = unsafe { staging.currentItem() } {
            if unsafe { item.status() } == AVPlayerItemStatus::Failed {
                native.hold_playing = None;
                apply_rate(&native.player, rate);
                return;
            }
        }
        unsafe { native.layer.setPlayer(Some(&staging)) };
        apply_rate(&staging, rate);
        native.player = staging;
        native.media = proxy;
        native.using_proxy = true;
        native.hold_playing = None;
    });
}

fn lookup_proxy(app: &AppHandle, source: &str) -> Result<Option<std::path::PathBuf>, String> {
    let cache = media::cache_dir(app, "previews")?;
    let found = previews::playback_proxy(&cache, Path::new(source));
    if let Some(file) = &found {
        previews::mark_proxy_used(file);
    }
    Ok(found)
}

fn resume_deferred(time: Option<f64>) {
    let deferred = PLAYER.with(|slot| {
        slot.borrow_mut()
            .as_mut()
            .and_then(|native| native.deferred.take())
    });
    let Some((proxy, at)) = deferred else {
        return;
    };
    let source = PLAYER.with(|slot| slot.borrow().as_ref().map(|native| native.path.clone()));
    let Some(source) = source else {
        return;
    };
    begin_adopt(source, proxy, time.or(at));
}

struct ScrubSeek {
    in_flight: bool,
    pending: Option<f64>,
}

thread_local! {
    static SCRUB: RefCell<ScrubSeek> = const {
        RefCell::new(ScrubSeek {
            in_flight: false,
            pending: None,
        })
    };
}

/// One exact scrub seek at a time. A newer time waits, and starts when this one finishes.
fn queue_scrub(seconds: f64) {
    let seconds = seconds.max(0.0);
    let launch = SCRUB.with(|slot| {
        let mut scrub = slot.borrow_mut();
        if scrub.in_flight {
            scrub.pending = Some(seconds);
            false
        } else {
            scrub.in_flight = true;
            scrub.pending = None;
            true
        }
    });
    if launch {
        start_scrub(seconds);
    }
}

fn start_scrub(seconds: f64) {
    let started = PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return false;
        };
        let time = unsafe { CMTime::with_seconds(seconds, 600) };
        let zero = unsafe { CMTime::with_seconds(0.0, 600) };
        let handler = RcBlock::new(move |finished: Bool| {
            scrub_finished(finished.as_bool(), seconds);
        });
        unsafe {
            native
                .player
                .seekToTime_toleranceBefore_toleranceAfter_completionHandler(
                    time, zero, zero, &handler,
                );
        }
        true
    });
    if !started {
        SCRUB.with(|slot| {
            let mut scrub = slot.borrow_mut();
            scrub.in_flight = false;
            scrub.pending = None;
        });
    }
}

fn scrub_finished(finished: bool, sought: f64) {
    let next = SCRUB.with(|slot| {
        let mut scrub = slot.borrow_mut();
        scrub.in_flight = false;
        // An exact release seek, or a new clip, interrupts this one. Don't catch up over it.
        if !finished {
            scrub.pending = None;
            return None;
        }
        match scrub.pending.take() {
            Some(time) if (time - sought).abs() > (1.0 / 600.0) => Some(time),
            _ => None,
        }
    });
    if let Some(time) = next {
        SCRUB.with(|slot| slot.borrow_mut().in_flight = true);
        start_scrub(time);
    }
}

fn seek_to(seconds: f64, exact: bool) {
    let on_proxy = PLAYER.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|native| native.using_proxy)
            .unwrap_or(false)
    });
    // Dragging and rewind pass exact: false. On a proxy those steps stay
    // sample-accurate, one at a time, and a newer time replaces the one in flight.
    if !exact {
        let _ = on_proxy;
        queue_scrub(seconds);
        return;
    }
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let Some(native) = slot.as_ref() else {
            return;
        };
        let time = unsafe { CMTime::with_seconds(seconds.max(0.0), 600) };
        let zero = unsafe { CMTime::with_seconds(0.0, 600) };
        unsafe {
            native
                .player
                .seekToTime_toleranceBefore_toleranceAfter(time, zero, zero);
        }
    });
}

fn set_rate(rate: f32) {
    set_wanted_rate(rate);
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return;
        };
        if native.hold_playing.is_some() {
            native.hold_playing = Some(rate > 0.05);
            return;
        }
        apply_rate(&native.player, rate);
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
    clip_x: Option<f64>,
    clip_y: Option<f64>,
    clip_width: Option<f64>,
    clip_height: Option<f64>,
    generation: Option<u64>,
    seq: Option<u64>,
) -> Result<(), String> {
    remember_app(&app);
    let window = window(&app)?;
    on_main(&app, move || {
        if frame_is_stale(generation, seq) {
            return Ok(());
        }
        ensure(&window)?;
        // ensure() captured the webview only inside that function. Re-read it.
        let handle = window.window_handle().map_err(|e| e.to_string())?;
        let RawWindowHandle::AppKit(appkit) = handle.as_raw() else {
            return Err("This player only runs in the macOS app.".into());
        };
        let webview = unsafe { &*(appkit.ns_view.as_ptr() as *const NSView) };
        attach_host(webview);
        if let Some(parent) = webview.window() {
            watch_parent_window(&parent);
        }
        LAST_FRAME.with(|slot| {
            slot.set(Some(PageFrame {
                x,
                y,
                width,
                height,
                visible,
                clip_x: clip_x.unwrap_or(x),
                clip_y: clip_y.unwrap_or(y),
                clip_width: clip_width.unwrap_or(width),
                clip_height: clip_height.unwrap_or(height),
            }));
        });
        apply_frame(
            x,
            y,
            width,
            height,
            visible,
            clip_x.unwrap_or(x),
            clip_y.unwrap_or(y),
            clip_width.unwrap_or(width),
            clip_height.unwrap_or(height),
            false,
        );
        Ok(())
    })?
}

#[tauri::command]
pub fn player_open(app: AppHandle, path: String) -> Result<(), String> {
    remember_app(&app);
    let window = window(&app)?;
    on_main(&app, {
        let path = path.clone();
        let window = window.clone();
        move || {
            ensure(&window)?;
            open_path(path)
        }
    })??;
    // The camera file is already up. Swap only when a finished proxy is waiting.
    if let Some(proxy) = lookup_proxy(&app, &path)? {
        let proxy = proxy.to_string_lossy().into_owned();
        on_main(&app, move || begin_adopt(path, proxy, None))?;
    }
    Ok(())
}

#[tauri::command]
pub fn player_preload(app: AppHandle, path: String) -> Result<(), String> {
    let window = window(&app)?;
    let media = lookup_proxy(&app, &path)?
        .map(|file| file.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    on_main(&app, move || {
        ensure(&window)?;
        preload_media(path, media)
    })?
}

/// Puts the open clip on the camera file, at the same time, and drops a proxy preload.
fn show_camera(source: String, at: f64) -> Result<(), String> {
    let mtm = marker()?;
    let item = item_for(&source, mtm)?;
    let rate = wanted_rate();
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return Err("The player is not on screen.".to_string());
        };
        if native.path != source {
            return Ok(());
        }
        native.adopt_gen = native.adopt_gen.wrapping_add(1);
        native.pending = None;
        native.deferred = None;
        native.hold_playing = None;
        native.preload = None;
        native.preload_source.clear();
        native.preload_media.clear();
        unsafe {
            native.player.replaceCurrentItemWithPlayerItem(Some(&item));
        }
        native.media = source;
        native.using_proxy = false;
        Ok(())
    })?;
    seek_to(at, true);
    set_rate(rate);
    Ok(())
}

fn clear_preload() {
    PLAYER.with(|slot| {
        let mut borrowed = slot.borrow_mut();
        let Some(native) = borrowed.as_mut() else {
            return;
        };
        native.preload = None;
        native.preload_source.clear();
        native.preload_media.clear();
    });
}

/// Follows the proxy playback setting for the clip that is already open.
#[tauri::command]
pub fn player_sync_proxy(app: AppHandle) -> Result<(), String> {
    let snapshot = on_main(&app, || {
        clear_preload();
        PLAYER.with(|slot| {
            let slot = slot.borrow();
            slot.as_ref().map(|native| {
                let time = finite(unsafe { native.player.currentTime().seconds() });
                (native.path.clone(), native.using_proxy, time)
            })
        })
    })?;
    let Some((path, using_proxy, time)) = snapshot else {
        return Ok(());
    };
    if previews::proxy_playback_enabled() {
        if !using_proxy {
            if let Some(proxy) = lookup_proxy(&app, &path)? {
                let proxy = proxy.to_string_lossy().into_owned();
                on_main(&app, move || begin_adopt(path, proxy, Some(time)))?;
            }
        }
    } else if using_proxy {
        on_main(&app, move || show_camera(path, time))??;
    }
    Ok(())
}

/// Swap the open clip to its finished proxy. `time` is the scrub-release position.
#[tauri::command]
pub fn player_adopt(
    app: AppHandle,
    source: String,
    proxy: String,
    time: Option<f64>,
) -> Result<(), String> {
    let Some(expected) = lookup_proxy(&app, &source)? else {
        return Ok(());
    };
    if expected != Path::new(&proxy) {
        return Ok(());
    }
    on_main(&app, move || begin_adopt(source, proxy, time))
}

/// The scrub bar is down. A proxy that becomes ready waits until this is false.
#[tauri::command]
pub fn player_scrub_drag(app: AppHandle, active: bool, time: Option<f64>) -> Result<(), String> {
    on_main(&app, move || {
        SCRUB_DRAG.with(|flag| flag.set(active));
        if !active {
            resume_deferred(time);
        }
    })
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

#[cfg(test)]
mod tests {
    use super::scrub_seconds;

    #[test]
    fn drag_maps_the_picture_edges_to_the_clip() {
        assert_eq!(scrub_seconds(0.0, 640.0, 60.0), 0.0);
        assert_eq!(scrub_seconds(640.0, 640.0, 60.0), 60.0);
        assert_eq!(scrub_seconds(320.0, 640.0, 60.0), 30.0);
        assert_eq!(scrub_seconds(-20.0, 640.0, 60.0), 0.0);
        assert_eq!(scrub_seconds(800.0, 640.0, 60.0), 60.0);
        assert_eq!(scrub_seconds(10.0, 0.0, 60.0), 0.0);
    }
}
