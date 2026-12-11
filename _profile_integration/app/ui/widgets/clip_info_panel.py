from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import customtkinter as ctk

from app.core.clip_metadata import build_clip_metadata
from app.ui.scroll_bind import refresh_trackpad_scroll
from app.ui.theme_tokens import (
    GLASS_FILL,
    GRAPHITE,
    MIST_MUTED,
    RADIUS_PANEL,
    ctk_pair,
)
from app.ui.widgets.glass_card import GlassCard


class ClipInfoPanel(GlassCard):
    """Collapsible right-rail clip metadata (Finder-style list)."""

    LABEL_WIDTH = 108

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_toggle: Callable[[bool], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, radius=RADIUS_PANEL, width=280, **kwargs)
        self.grid_propagate(False)
        self.on_toggle = on_toggle
        self._expanded = True

        host = self.surface
        host.grid_columnconfigure(0, weight=1)
        host.grid_rowconfigure(1, weight=1)

        header = ctk.CTkFrame(host, fg_color="transparent")
        header.grid(row=0, column=0, sticky="ew", padx=4, pady=(4, 2))
        header.grid_columnconfigure(0, weight=1)

        self.toggle_btn = ctk.CTkButton(
            header,
            text="Info  ▾",
            height=28,
            anchor="w",
            fg_color="transparent",
            hover_color=ctk_pair(GLASS_FILL),
            command=self._toggle,
        )
        self.toggle_btn.grid(row=0, column=0, sticky="ew")

        self.body = ctk.CTkScrollableFrame(
            host,
            fg_color="transparent",
            label_fg_color=ctk_pair(GRAPHITE),
        )
        self.body.grid(row=1, column=0, sticky="nsew", padx=2, pady=(0, 4))
        self.body.grid_columnconfigure(0, weight=1)

        refresh_trackpad_scroll(self.body)
        self.set_clip(None)

    @property
    def expanded(self) -> bool:
        return self._expanded

    def _toggle(self) -> None:
        self._expanded = not self._expanded
        if self._expanded:
            self.body.grid()
            self.toggle_btn.configure(text="Info  ▾")
            self.configure(width=280)
        else:
            self.body.grid_remove()
            self.toggle_btn.configure(text="◀")
            self.configure(width=48)
        if self.on_toggle:
            self.on_toggle(self._expanded)

    def _add_section(self, parent: ctk.CTkFrame, title: str, row: int) -> int:
        ctk.CTkLabel(
            parent,
            text=title.upper(),
            font=ctk.CTkFont(size=11, weight="bold"),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
        ).grid(row=row, column=0, sticky="w", padx=8, pady=(10, 4))
        return row + 1

    def _add_row(self, parent: ctk.CTkFrame, row: int, label: str, value: str) -> int:
        inner = ctk.CTkFrame(parent, fg_color="transparent")
        inner.grid(row=row, column=0, sticky="ew", padx=2, pady=0)
        inner.grid_columnconfigure(1, weight=1)
        ctk.CTkLabel(
            inner,
            text=label,
            width=self.LABEL_WIDTH,
            anchor="w",
            font=ctk.CTkFont(size=12),
            text_color=ctk_pair(MIST_MUTED),
        ).grid(row=0, column=0, sticky="w", padx=(6, 4), pady=3)
        ctk.CTkLabel(
            inner,
            text=value,
            anchor="w",
            justify="left",
            wraplength=148,
            font=ctk.CTkFont(size=12),
        ).grid(row=0, column=1, sticky="w", padx=(0, 6), pady=3)
        return row + 1

    def set_clip(self, path: Path | None) -> None:
        for child in self.body.winfo_children():
            child.destroy()

        sheet = ctk.CTkFrame(self.body, fg_color="transparent")
        sheet.pack(fill="x", padx=2, pady=2)
        sheet.grid_columnconfigure(0, weight=1)

        grid_row = 0
        for section in build_clip_metadata(path):
            grid_row = self._add_section(sheet, section.title, grid_row)
            for label, value in section.rows:
                grid_row = self._add_row(sheet, grid_row, label, value)

        refresh_trackpad_scroll(self.body)