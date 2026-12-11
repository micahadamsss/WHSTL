from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.custom_tags import custom_tag_token
from app.core.tag_registry import (
    PALETTE_INSERTS,
    is_structure_token,
    normalize_structure_tokens,
    template_from_parts,
    token_label,
    tokens_from_template,
    tokens_only,
)


class FilenameStructureBuilder(ctk.CTkFrame):
    """Drag tag chips to define filename order; separators stay between tags only."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_change: Callable[[], None] | None = None,
        *,
        show_heading: bool = False,
        separator: str = "_",
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self._separator = separator or "_"
        self._tokens: list[str] = ["[GameTag]"]
        self._drag_token_idx: int | None = None
        self._drag_ghost: ctk.CTkLabel | None = None
        self._custom_palette: dict[str, str] = {}
        self.grid_columnconfigure(0, weight=1)

        row = 0
        if show_heading:
            ctk.CTkLabel(
                self,
                text="Filename structure",
                font=ctk.CTkFont(size=18, weight="bold"),
                anchor="w",
            ).grid(row=row, column=0, sticky="w", padx=8, pady=(8, 4))
            row += 1

        ctk.CTkLabel(
            self,
            text="Drag a tag with the cursor · click below to append · × removes",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
            wraplength=640,
            justify="left",
        ).grid(row=row, column=0, sticky="w", padx=8, pady=(0, 8))
        row += 1

        self.structure_strip = ctk.CTkFrame(
            self, fg_color=("gray92", "gray18"), height=58
        )
        self.structure_strip.grid(row=row, column=0, sticky="ew", padx=8, pady=(0, 8))
        row += 1

        self.preview_label = ctk.CTkLabel(
            self,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=("gray30", "gray70"),
            anchor="w",
        )
        self.preview_label.grid(row=row, column=0, sticky="w", padx=8, pady=(0, 8))
        row += 1

        ctk.CTkLabel(
            self,
            text="Tags",
            font=ctk.CTkFont(size=13, weight="bold"),
            anchor="w",
        ).grid(row=row, column=0, sticky="w", padx=8, pady=(4, 6))
        row += 1

        self.palette = ctk.CTkFrame(self, fg_color="transparent")
        self.palette.grid(row=row, column=0, sticky="ew", padx=8, pady=(0, 8))
        self._build_palette()
        self._render_structure()

    def set_separator(self, separator: str) -> None:
        self._separator = separator or "_"
        self._tokens = tokens_only(
            normalize_structure_tokens(self._tokens, self._separator)
        )
        self._render_structure()
        self._notify()

    def get_separator(self) -> str:
        return self._separator

    def set_custom_tags(self, names: list[str]) -> None:
        self._custom_palette = {name: custom_tag_token(name) for name in names}
        self._build_palette()

    def set_from_template(self, template: str) -> None:
        self._tokens = tokens_from_template(template)
        self._render_structure()
        self._notify()

    def get_template(self) -> str:
        return template_from_parts(self._tokens, self._separator)

    def _notify(self) -> None:
        self.preview_label.configure(text=self.get_template() or "(empty)")
        if self.on_change:
            self.on_change()

    def _build_palette(self) -> None:
        for child in self.palette.winfo_children():
            child.destroy()
        for label, key in (
            ("Game Tag", "game_tag"),
            ("Period", "period"),
            ("Player", "player"),
            ("Action", "action"),
            ("Shot Ranking", "shot_ranking"),
        ):
            self._palette_btn(label, PALETTE_INSERTS[key][0])
        for label, token in self._custom_palette.items():
            self._palette_btn(label, token)

    def _palette_btn(self, label: str, token: str) -> None:
        ctk.CTkButton(
            self.palette,
            text=label,
            height=30,
            fg_color=("gray80", "gray32"),
            hover_color=("gray70", "gray40"),
            command=lambda t=token: self._append_token(t),
        ).pack(side="left", padx=3, pady=2)

    def _append_token(self, token: str) -> None:
        self._tokens.append(token)
        self._tokens = tokens_only(
            normalize_structure_tokens(self._tokens, self._separator)
        )
        self._render_structure()
        self._notify()

    def _remove_token(self, token_idx: int) -> None:
        if 0 <= token_idx < len(self._tokens):
            del self._tokens[token_idx]
            if not self._tokens:
                self._tokens = ["[GameTag]"]
            self._render_structure()
            self._notify()

    def _render_structure(self) -> None:
        for child in self.structure_strip.winfo_children():
            child.destroy()
        self._drag_ghost = None

        for token_idx, token in enumerate(self._tokens):
            if token_idx > 0:
                ctk.CTkLabel(
                    self.structure_strip,
                    text=self._separator if self._separator != " " else "␣",
                    font=ctk.CTkFont(size=14, weight="bold"),
                    text_color=("gray50", "gray55"),
                ).pack(side="left", padx=2)

            dragging = self._drag_token_idx == token_idx
            chip = ctk.CTkFrame(
                self.structure_strip,
                fg_color=("gray65", "gray35") if dragging else ("gray78", "gray28"),
                cursor="hand2",
            )
            chip.pack(side="left", padx=3, pady=6)
            lbl = ctk.CTkLabel(
                chip,
                text=f"⠿ {token_label(token)}",
                font=ctk.CTkFont(size=13, weight="bold"),
                cursor="hand2",
            )
            lbl.pack(side="left", padx=(8, 2), pady=4)
            if not dragging:
                ctk.CTkButton(
                    chip,
                    text="×",
                    width=28,
                    height=24,
                    fg_color="transparent",
                    hover_color=("gray65", "gray40"),
                    command=lambda i=token_idx: self._remove_token(i),
                ).pack(side="right", padx=4)

            for w in (chip, lbl):
                w.bind(
                    "<ButtonPress-1>",
                    lambda e, i=token_idx, t=token: self._begin_drag(e, i, t),
                )
                w.bind("<B1-Motion>", self._drag_motion)
                w.bind("<ButtonRelease-1>", self._end_drag)

    def _begin_drag(self, event, token_idx: int, token: str) -> None:
        self._drag_token_idx = token_idx
        root = self.winfo_toplevel()
        self._drag_ghost = ctk.CTkLabel(
            root,
            text=f"⠿ {token_label(token)}",
            fg_color=("gray70", "gray30"),
            corner_radius=6,
            padx=10,
            pady=6,
        )
        self._drag_ghost.place(x=event.x_root + 12, y=event.y_root + 8)
        self._render_structure()

    def _drag_motion(self, event) -> None:
        if self._drag_token_idx is None:
            return
        if self._drag_ghost:
            self._drag_ghost.place(x=event.x_root + 12, y=event.y_root + 8)
        target = self._token_index_at_x(event.x_root)
        if target is None or target == self._drag_token_idx:
            return
        token = self._tokens.pop(self._drag_token_idx)
        self._drag_token_idx = target
        self._tokens.insert(target, token)
        self._render_structure()

    def _end_drag(self, _event) -> None:
        if self._drag_ghost:
            self._drag_ghost.destroy()
            self._drag_ghost = None
        self._drag_token_idx = None
        self._tokens = tokens_only(
            normalize_structure_tokens(self._tokens, self._separator)
        )
        self._render_structure()
        self._notify()

    def _token_index_at_x(self, x_root: int) -> int | None:
        frames = [
            c for c in self.structure_strip.winfo_children() if isinstance(c, ctk.CTkFrame)
        ]
        if not frames:
            return 0
        for pos, child in enumerate(frames):
            try:
                x1 = child.winfo_rootx()
                x2 = x1 + child.winfo_width()
                mid = (x1 + x2) // 2
                if x_root < mid:
                    return pos
            except Exception:
                continue
        return len(frames) - 1