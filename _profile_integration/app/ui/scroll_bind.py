from __future__ import annotations

import sys
import weakref

import customtkinter as ctk
import tkinter as tk

_REGISTRY: list[weakref.ReferenceType[ctk.CTkScrollableFrame]] = []
_GLOBAL_INSTALLED = False
_HOVER_TARGET: ctk.CTkScrollableFrame | None = None

# Higher numbers = slower scrolling
TRACKPAD_SPEED_DIVISOR = 3.0
MOUSE_WHEEL_SPEED_DIVISOR = 2.0
_TOUCHPAD_ACCUM: dict[int, float] = {}


def _living_scrollables() -> list[ctk.CTkScrollableFrame]:
    out: list[ctk.CTkScrollableFrame] = []
    for ref in _REGISTRY:
        frame = ref()
        if frame is not None:
            out.append(frame)
    return out


def register_scrollable(scrollable: ctk.CTkScrollableFrame) -> None:
    for ref in _REGISTRY:
        if ref() is scrollable:
            return
    _REGISTRY.append(weakref.ref(scrollable))


def _is_descendant(widget: tk.Misc | None, ancestor: tk.Misc | None) -> bool:
    current = widget
    while current is not None:
        if current == ancestor:
            return True
        try:
            current = current.master
        except Exception:
            break
    return False


def _pointer_inside(scrollable: ctk.CTkScrollableFrame, x_root: int, y_root: int) -> bool:
    try:
        if not scrollable.winfo_ismapped():
            return False
        x = scrollable.winfo_rootx()
        y = scrollable.winfo_rooty()
        w = max(scrollable.winfo_width(), 1)
        h = max(scrollable.winfo_height(), 1)
        return x <= x_root < x + w and y <= y_root < y + h
    except tk.TclError:
        return False


def _ancestor_scrollable(widget: tk.Misc | None) -> ctk.CTkScrollableFrame | None:
    while widget is not None:
        if isinstance(widget, ctk.CTkScrollableFrame):
            return widget
        for scrollable in _living_scrollables():
            parent_frame = getattr(scrollable, "_parent_frame", None)
            parent_canvas = getattr(scrollable, "_parent_canvas", None)
            if _is_descendant(widget, parent_frame) or _is_descendant(widget, parent_canvas):
                return scrollable
            if _is_descendant(widget, scrollable):
                return scrollable
        try:
            widget = widget.master
        except Exception:
            break
    return None


def _scrollable_under_pointer(
    toplevel: ctk.CTkBaseClass, event: tk.Event
) -> ctk.CTkScrollableFrame | None:
    global _HOVER_TARGET

    x_root = int(event.x_root)
    y_root = int(event.y_root)

    if _HOVER_TARGET is not None and _pointer_inside(_HOVER_TARGET, x_root, y_root):
        return _HOVER_TARGET

    hits = [
        sf
        for sf in _living_scrollables()
        if _pointer_inside(sf, x_root, y_root)
    ]
    if hits:
        return hits[-1]

    widget = getattr(event, "widget", None)
    scrollable = _ancestor_scrollable(widget)
    if scrollable is not None:
        return scrollable

    try:
        widget = toplevel.winfo_containing(x_root, y_root)
    except tk.TclError:
        widget = None
    return _ancestor_scrollable(widget)


def _decode_touchpad_delta_y(event: tk.Event) -> int:
    """Tk 9 macOS trackpad uses <TouchpadScroll> with packed x/y deltas."""
    try:
        widget = getattr(event, "widget", None)
        top = widget.winfo_toplevel() if widget is not None else None
        if top is not None:
            parts = top.tk.call("tk::PreciseScrollDeltas", event.delta)
            if isinstance(parts, (list, tuple)) and len(parts) >= 2:
                return int(parts[1])
    except tk.TclError:
        pass

    raw = int(getattr(event, "delta", 0) or 0) & 0xFFFFFFFF
    delta_y = raw & 0xFFFF
    if delta_y >= 0x8000:
        delta_y -= 0x10000
    return delta_y


def _apply_canvas_scroll(scrollable: ctk.CTkScrollableFrame, steps: int) -> None:
    if steps == 0:
        return
    scrollable._parent_canvas.yview_scroll(-steps, "units")


def _slow_touchpad_steps(scrollable: ctk.CTkScrollableFrame, delta_y: int) -> int:
    if delta_y == 0:
        return 0
    key = id(scrollable)
    _TOUCHPAD_ACCUM[key] = _TOUCHPAD_ACCUM.get(key, 0.0) + (
        delta_y / TRACKPAD_SPEED_DIVISOR
    )
    accum = _TOUCHPAD_ACCUM[key]
    if abs(accum) < 1.0:
        return 0
    steps = int(accum)
    _TOUCHPAD_ACCUM[key] = accum - steps
    return steps


def _slow_wheel_steps(steps: int) -> int:
    if steps == 0 or MOUSE_WHEEL_SPEED_DIVISOR <= 1:
        return steps
    slowed = int(steps / MOUSE_WHEEL_SPEED_DIVISOR)
    if slowed == 0:
        slowed = 1 if steps > 0 else -1
    return slowed


def _scroll_touchpad(scrollable: ctk.CTkScrollableFrame, event: tk.Event) -> None:
    delta_y = _decode_touchpad_delta_y(event)
    if delta_y == 0:
        return
    _apply_canvas_scroll(scrollable, _slow_touchpad_steps(scrollable, delta_y))


def _scroll_yview(scrollable: ctk.CTkScrollableFrame, event: tk.Event) -> None:
    canvas = scrollable._parent_canvas

    if getattr(event, "num", None) == 4:
        canvas.yview_scroll(_slow_wheel_steps(-2), "units")
        return
    if getattr(event, "num", None) == 5:
        canvas.yview_scroll(_slow_wheel_steps(2), "units")
        return

    for method_name in ("_mouse_wheel_all", "_on_mousewheel", "_mouse_wheel_event"):
        method = getattr(scrollable, method_name, None)
        if callable(method):
            try:
                method(event)
                return
            except Exception:
                pass

    raw = getattr(event, "delta", 0) or 0
    try:
        delta = float(raw)
    except (TypeError, ValueError):
        return
    if delta == 0:
        return

    if sys.platform == "darwin":
        if abs(delta) >= 120:
            steps = int(-delta / 120)
        else:
            steps = -int(round(delta / 6)) or (-1 if delta > 0 else 1)
    elif abs(delta) >= 120:
        steps = int(-delta / 120)
    else:
        steps = -int(round(delta)) or (-1 if delta > 0 else 1)

    _apply_canvas_scroll(scrollable, _slow_wheel_steps(steps))


def _focus_scroll_canvas(scrollable: ctk.CTkScrollableFrame) -> None:
    try:
        scrollable._parent_canvas.focus_set()
    except Exception:
        pass


def _safe_bind_all(root: tk.Misc, sequence: str, callback) -> None:
    try:
        tk.Misc.bind_all(root, sequence, callback, add="+")
    except tk.TclError:
        pass


def _set_hover_target(scrollable: ctk.CTkScrollableFrame) -> None:
    global _HOVER_TARGET
    _HOVER_TARGET = scrollable
    _focus_scroll_canvas(scrollable)


def bind_trackpad_scroll(scrollable: ctk.CTkScrollableFrame) -> None:
    """Bind mouse wheel + macOS trackpad scroll for one scroll frame."""
    register_scrollable(scrollable)

    def _on_mousewheel(event: tk.Event) -> str:
        _scroll_yview(scrollable, event)
        return "break"

    def _on_touchpad(event: tk.Event) -> str:
        _scroll_touchpad(scrollable, event)
        return "break"

    def _on_enter(_event: tk.Event | None = None) -> None:
        _set_hover_target(scrollable)

    def _bind_widget(widget: tk.Misc) -> None:
        widget.bind("<MouseWheel>", _on_mousewheel, add="+")
        widget.bind("<Button-4>", _on_mousewheel, add="+")
        widget.bind("<Button-5>", _on_mousewheel, add="+")
        widget.bind("<TouchpadScroll>", _on_touchpad, add="+")
        widget.bind("<Enter>", _on_enter, add="+")
        for child in widget.winfo_children():
            _bind_widget(child)

    _bind_widget(scrollable)
    if hasattr(scrollable, "_parent_canvas"):
        _bind_widget(scrollable._parent_canvas)
    if hasattr(scrollable, "_parent_frame"):
        _bind_widget(scrollable._parent_frame)
    if hasattr(scrollable, "_scrollbar"):
        _bind_widget(scrollable._scrollbar)


def refresh_trackpad_scroll(scrollable: ctk.CTkScrollableFrame) -> None:
    """Re-bind after children are added dynamically."""
    bind_trackpad_scroll(scrollable)


def install_global_trackpad_scroll(toplevel: ctk.CTkBaseClass) -> None:
    """Route trackpad / mouse wheel to the scroll frame under the pointer."""
    global _GLOBAL_INSTALLED
    if _GLOBAL_INSTALLED:
        return
    _GLOBAL_INSTALLED = True

    root = toplevel.winfo_toplevel()

    def _route_scroll(event: tk.Event, *, touchpad: bool) -> str | None:
        scrollable = _scrollable_under_pointer(root, event)
        if scrollable is None:
            return None
        _focus_scroll_canvas(scrollable)
        if touchpad:
            _scroll_touchpad(scrollable, event)
        else:
            _scroll_yview(scrollable, event)
        return "break"

    def _on_mousewheel(event: tk.Event) -> str | None:
        return _route_scroll(event, touchpad=False)

    def _on_touchpad(event: tk.Event) -> str | None:
        return _route_scroll(event, touchpad=True)

    for sequence in ("<MouseWheel>", "<Button-4>", "<Button-5>"):
        _safe_bind_all(root, sequence, _on_mousewheel)
    _safe_bind_all(root, "<TouchpadScroll>", _on_touchpad)