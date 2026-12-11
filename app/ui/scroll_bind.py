from __future__ import annotations

import customtkinter as ctk
import tkinter as tk


def bind_trackpad_scroll(scrollable: ctk.CTkScrollableFrame) -> None:
    """Route trackpad / mouse wheel events to a CTkScrollableFrame (including over child widgets)."""
    canvas = scrollable._parent_canvas

    def _on_mousewheel(event) -> str | None:
        if getattr(event, "num", None) == 4:
            canvas.yview_scroll(-3, "units")
            return "break"
        if getattr(event, "num", None) == 5:
            canvas.yview_scroll(3, "units")
            return "break"
        delta = int(event.delta)
        if delta == 0:
            return "break"
        if abs(delta) >= 120:
            steps = int(-delta / 120)
        else:
            steps = -delta
        canvas.yview_scroll(steps, "units")
        return "break"

    def _bind_widget(widget: tk.Misc) -> None:
        widget.bind("<MouseWheel>", _on_mousewheel, add="+")
        widget.bind("<Button-4>", _on_mousewheel, add="+")
        widget.bind("<Button-5>", _on_mousewheel, add="+")
        for child in widget.winfo_children():
            _bind_widget(child)

    _bind_widget(scrollable)
    if hasattr(scrollable, "_parent_frame"):
        _bind_widget(scrollable._parent_frame)
