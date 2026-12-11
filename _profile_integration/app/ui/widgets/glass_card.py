from __future__ import annotations

import tkinter as tk

import customtkinter as ctk

from app.ui.theme_tokens import (
    AMBIENT_BASE,
    GLASS_FILL,
    INK,
    PANEL_BORDER,
    PANEL_SURFACE,
    RADIUS_CARD,
    RADIUS_PANEL,
    blend_hex,
    ctk_pair,
)

try:
    from PIL import Image, ImageTk
except ImportError:  # pragma: no cover
    Image = None  # type: ignore
    ImageTk = None  # type: ignore

_BORDER_INSET = 1

# Darker grey gradient on the inside face (top-left darker → bottom-right slightly lighter).
_SURFACE_DARK = blend_hex(AMBIENT_BASE, INK, 0.62)
_SURFACE_LIGHT = blend_hex(AMBIENT_BASE, PANEL_SURFACE, 0.28)


def _hex_to_rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def sample_surface_gradient(x_norm: float, y_norm: float) -> str:
    """y_norm 0 = top, 1 = bottom."""
    corner_dark = (1.0 - x_norm) * (1.0 - y_norm)
    corner_lift = x_norm * y_norm
    color = blend_hex(_SURFACE_DARK, _SURFACE_LIGHT, y_norm * 0.35)
    color = blend_hex(color, _SURFACE_DARK, corner_dark * 0.25)
    color = blend_hex(color, _SURFACE_LIGHT, corner_lift * 0.15)
    return color


class GlassCard(ctk.CTkFrame):
    """Rounded border + dark grey gradient surface; put widgets on `.surface`."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        *,
        radius: int = RADIUS_CARD,
        **kwargs,
    ) -> None:
        base = ctk_pair(AMBIENT_BASE)
        super().__init__(
            master,
            fg_color=base,
            bg_color=base,
            border_color=ctk_pair(PANEL_BORDER),
            border_width=1,
            corner_radius=radius,
            **kwargs,
        )
        self.corner_radius = radius
        self._surface_photo: ImageTk.PhotoImage | None = None
        self._paint_job: str | None = None

        self._inset = ctk.CTkFrame(
            self,
            fg_color="transparent",
            bg_color="transparent",
            border_width=0,
            corner_radius=0,
        )
        self._inset.pack(
            fill="both", expand=True, padx=_BORDER_INSET, pady=_BORDER_INSET
        )
        self._inset.grid_rowconfigure(0, weight=1)
        self._inset.grid_columnconfigure(0, weight=1)

        self._surface_bg = ctk.CTkLabel(
            self._inset,
            text="",
            fg_color="transparent",
        )
        self._surface_bg.grid(row=0, column=0, sticky="nsew")

        self.surface = ctk.CTkFrame(
            self._inset,
            fg_color="transparent",
            bg_color="transparent",
            border_width=0,
            corner_radius=0,
        )
        self.surface.grid(row=0, column=0, sticky="nsew")
        self.surface.grid_columnconfigure(0, weight=1)
        self.surface.grid_rowconfigure(0, weight=1)

        self.bind("<Configure>", self._schedule_paint, add="+")
        self.after(30, self._paint_surface)

    def _inset_size(self) -> tuple[int, int]:
        self.update_idletasks()
        width = max(self._inset.winfo_width(), 4)
        height = max(self._inset.winfo_height(), 4)
        return width, height

    def _schedule_paint(self, _event: tk.Event | None = None) -> None:
        if self._paint_job is not None:
            self.after_cancel(self._paint_job)
        self._paint_job = self.after(32, self._paint_surface)

    def _paint_surface(self, _event: tk.Event | None = None) -> None:
        self._paint_job = None
        width, height = self._inset_size()
        if width < 4 or height < 4:
            return
        if Image is None or ImageTk is None:
            return
        scale_w = max(1, width // 3)
        scale_h = max(1, height // 3)
        img = Image.new("RGB", (scale_w, scale_h))
        pixels = img.load()
        for y in range(scale_h):
            yn = y / max(scale_h - 1, 1)
            for x in range(scale_w):
                xn = x / max(scale_w - 1, 1)
                pixels[x, y] = _hex_to_rgb(sample_surface_gradient(xn, yn))
        img = img.resize((width, height), Image.Resampling.BILINEAR)
        self._surface_photo = ImageTk.PhotoImage(img)
        self._surface_bg.configure(image=self._surface_photo)
        self._surface_bg._tagr_photo = self._surface_photo  # type: ignore[attr-defined]

    def grid(self, *args, **kwargs):
        out = super().grid(*args, **kwargs)
        self.after(60, self._paint_surface)
        return out


def glass_panel_kwargs(*, radius: int = RADIUS_PANEL) -> dict:
    """Legacy single-layer card (e.g. gate dialog)."""
    return {
        "fg_color": ctk_pair(GLASS_FILL),
        "bg_color": ctk_pair(AMBIENT_BASE),
        "border_color": ctk_pair(PANEL_BORDER),
        "border_width": 1,
        "corner_radius": radius,
    }