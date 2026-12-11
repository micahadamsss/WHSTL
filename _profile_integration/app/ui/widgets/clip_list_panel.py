from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
import queue

import customtkinter as ctk

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None  # type: ignore

from app.core.thumbnail_cache import request_thumbnail
from app.ui.scroll_bind import refresh_trackpad_scroll
from app.ui.theme_tokens import (
    AMBIENT_BASE,
    INK,
    MIST_MUTED,
    PANEL_BORDER_DIM,
    PANEL_SURFACE,
    PILL_SIGNAL_BG,
    blend_hex,
    ctk_pair,
)

# Clip bin scroll matches panel surface tone (solid fallback under gradient cards).
CLIP_BIN_SCROLL_FG = ctk_pair(blend_hex(PANEL_SURFACE, INK, 0.35))

_BATCH_SIZE = 48
_COLUMNS = 2
_THUMB_SIZE = (118, 66)
_PLACEHOLDER = "#1A1D26"


class ClipListPanel(ctk.CTkFrame):
    """Finder-style clip grid with lazy thumbnails and batched row creation."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_press: Callable[[int, object], None],
        ui_queue: queue.SimpleQueue | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.on_press = on_press
        self._ui_queue = ui_queue
        self._paths: list[Path] = []
        self._selected: set[int] = set()
        self._cards: list[ctk.CTkFrame] = []
        self._thumb_labels: dict[int, ctk.CTkLabel] = {}
        self._build_cursor = 0
        self._pending_thumb: set[Path] = set()

        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(0, weight=1)

        self._scroll = ctk.CTkScrollableFrame(self, fg_color=CLIP_BIN_SCROLL_FG)
        self._scroll.grid(row=0, column=0, sticky="nsew")
        for col in range(_COLUMNS):
            self._scroll.grid_columnconfigure(col, weight=1, uniform="clips")

        refresh_trackpad_scroll(self._scroll)

    def set_paths(self, paths: list[Path]) -> None:
        self._paths = list(paths)
        self._build_cursor = 0
        self._pending_thumb.clear()
        for card in self._cards:
            card.destroy()
        self._cards.clear()
        self._thumb_labels.clear()
        self._schedule_batch()

    def set_selection(self, indices: set[int]) -> None:
        self._selected = set(indices)
        for i, card in enumerate(self._cards):
            if i in self._selected:
                card.configure(fg_color=ctk_pair(PILL_SIGNAL_BG), border_width=1)
            else:
                card.configure(
                    fg_color=("gray82", "#141820"),
                    border_width=1,
                    border_color=("gray70", "#2A2E3A"),
                )

    def _schedule_batch(self) -> None:
        if self._build_cursor >= len(self._paths):
            self._queue_thumbnails(0, min(len(self._paths), 80))
            return
        end = min(self._build_cursor + _BATCH_SIZE, len(self._paths))
        for index in range(self._build_cursor, end):
            self._add_card(index, self._paths[index])
        self._build_cursor = end
        self.after(1, self._schedule_batch)

    def _add_card(self, index: int, path: Path) -> None:
        row, col = divmod(index, _COLUMNS)
        card_fill = blend_hex(PANEL_SURFACE, "#FFFFFF", 0.06)
        card = ctk.CTkFrame(
            self._scroll,
            corner_radius=10,
            fg_color=ctk_pair(card_fill),
            bg_color=ctk_pair(AMBIENT_BASE),
            border_width=1,
            border_color=ctk_pair(GLASS_BORDER_DIM),
        )
        card.grid(row=row, column=col, sticky="nsew", padx=4, pady=4)
        card.grid_columnconfigure(0, weight=1)

        thumb = ctk.CTkLabel(
            card,
            text="",
            width=_THUMB_SIZE[0],
            height=_THUMB_SIZE[1],
            fg_color=_PLACEHOLDER,
            corner_radius=6,
        )
        thumb.grid(row=0, column=0, sticky="ew", padx=6, pady=(6, 2))

        name = path.name
        if len(name) > 22:
            name = name[:10] + "…" + name[-10:]
        title = ctk.CTkLabel(
            card,
            text=name,
            font=ctk.CTkFont(size=10),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
            wraplength=_THUMB_SIZE[0] + 8,
            justify="left",
        )
        title.grid(row=1, column=0, sticky="ew", padx=6, pady=(0, 6))

        for widget in (card, thumb, title):
            widget.bind(
                "<Button-1>",
                lambda e, i=index: self.on_press(i, e),
                add="+",
            )

        self._cards.append(card)
        self._thumb_labels[index] = thumb

    def _queue_thumbnails(self, start: int, end: int) -> None:
        for index in range(start, min(end, len(self._paths))):
            path = self._paths[index]
            if path in self._pending_thumb:
                continue
            self._pending_thumb.add(path)
            if self._ui_queue is not None:
                request_thumbnail(
                    path,
                    on_done=lambda p, jpg, idx=index: self._ui_queue.put(
                        ("thumbnail", (p, idx, jpg))
                    ),
                )
            else:
                request_thumbnail(
                    path,
                    self,
                    lambda p, jpg, idx=index: self._on_thumb(idx, p, jpg),
                )

    def apply_thumbnail(self, index: int, path: Path, jpg: Path | None) -> None:
        self._on_thumb(index, path, jpg)

    def _on_thumb(self, index: int, path: Path, jpg: Path | None) -> None:
        self._pending_thumb.discard(path)
        label = self._thumb_labels.get(index)
        if label is None or jpg is None or not jpg.is_file() or Image is None:
            return
        try:
            image = Image.open(jpg)
            ctk_img = ctk.CTkImage(
                light_image=image,
                dark_image=image,
                size=_THUMB_SIZE,
            )
            label.configure(image=ctk_img, text="")
            label._tagr_thumb = ctk_img  # type: ignore[attr-defined]
        except OSError:
            pass

    def refresh_visible_thumbnails(self) -> None:
        if not self._paths:
            return
        self._queue_thumbnails(0, min(len(self._paths), 120))