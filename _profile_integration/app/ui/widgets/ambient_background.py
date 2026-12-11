from __future__ import annotations

import math
import tkinter as tk

from app.ui.theme_tokens import (
    AMBIENT_BASE,
    AMBIENT_GOLD,
    AMBIENT_PURPLE,
    blend_hex,
)

try:
    from PIL import Image, ImageTk
except ImportError:  # pragma: no cover
    Image = None  # type: ignore
    ImageTk = None  # type: ignore

# Normalized radius: glow mostly within ~sqrt(2)*r corner zone (~1/8 screen feel at 0.36)
_GLOW_RADIUS = 0.36
_PURPLE_PEAK = 0.58
_GOLD_PEAK = 0.48


def _hex_to_rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def _corner_weight(
    x_norm: float, y_norm: float, corner_x: float, corner_y: float, peak: float
) -> float:
    dist = math.hypot(x_norm - corner_x, y_norm - corner_y)
    if dist >= _GLOW_RADIUS:
        return 0.0
    t = 1.0 - dist / _GLOW_RADIUS
    return (t * t) * peak


class AmbientBackground(tk.Canvas):
    """Near-black field with purple (bottom-left) and gold (top-right) corner blooms."""

    def __init__(self, master: tk.Misc, **kwargs) -> None:
        super().__init__(master, highlightthickness=0, bd=0, bg=AMBIENT_BASE, **kwargs)
        self._photo: ImageTk.PhotoImage | None = None
        self.bind("<Configure>", self._redraw)

    def _sample(self, x_norm: float, y_norm: float) -> str:
        color = AMBIENT_BASE
        purple_w = _corner_weight(x_norm, y_norm, 0.0, 1.0, _PURPLE_PEAK)
        gold_w = _corner_weight(x_norm, y_norm, 1.0, 0.0, _GOLD_PEAK)
        color = blend_hex(color, AMBIENT_PURPLE, purple_w)
        color = blend_hex(color, AMBIENT_GOLD, gold_w)
        return color

    def _redraw(self, _event=None) -> None:
        width = self.winfo_width()
        height = self.winfo_height()
        if width < 4 or height < 4:
            return

        if Image is not None and ImageTk is not None:
            scale_w = max(1, width // 2)
            scale_h = max(1, height // 2)
            img = Image.new("RGB", (scale_w, scale_h))
            pixels = img.load()
            for y in range(scale_h):
                y_norm = y / max(scale_h - 1, 1)
                for x in range(scale_w):
                    x_norm = x / max(scale_w - 1, 1)
                    pixels[x, y] = _hex_to_rgb(self._sample(x_norm, y_norm))
            img = img.resize((width, height), Image.Resampling.BILINEAR)
            self._photo = ImageTk.PhotoImage(img)
            self.delete("all")
            self.create_image(0, 0, anchor="nw", image=self._photo)
            return

        self.delete("all")
        for y in range(height):
            y_norm = y / max(height - 1, 1)
            fill = self._sample(0.5, y_norm)
            self.create_line(0, y, width, y, fill=fill, width=1)