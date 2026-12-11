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
        self._custom_palette: dict[str, str] = {}

        self._drag_from_idx: int | None = None
        self._drag_palette_token: str | None = None
        self._insert_idx: int | None = None
        self._drag_ghost: ctk.CTkLabel | None = None
        self._insert_marker: ctk.CTkFrame | None = None
        self._motion_bind: str | None = None
        self._release_bind: str | None = None
        self._drag_moved = False
        self._drag_start_x = 0
        self._drag_start_y = 0
        self._ghost_dx = 10
        self._ghost_dy = 10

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
            text="Drag tags into the structure bar to reorder · drop on a slot to insert · click a palette tag to append · × removes",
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
        self.structure_strip.pack_propagate(False)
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
        btn = ctk.CTkButton(
            self.palette,
            text=label,
            height=30,
            fg_color=("gray80", "gray32"),
            hover_color=("gray70", "gray40"),
            cursor="hand2",
        )
        btn.pack(side="left", padx=3, pady=2)
        btn.bind(
            "<ButtonPress-1>",
            lambda e, t=token, lbl=label: self._begin_palette_drag(e, t, lbl),
        )
        btn.bind(
            "<Double-Button-1>",
            lambda _e, t=token: self._append_token(t),
        )

    def _append_token(self, token: str) -> None:
        if self._drag_palette_token or self._drag_from_idx is not None:
            return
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

    def _structure_chip_frames(self) -> list[ctk.CTkFrame]:
        return [
            c
            for c in self.structure_strip.winfo_children()
            if isinstance(c, ctk.CTkFrame) and c is not self._insert_marker
        ]

    def _insert_index_at_x(self, x_root: int) -> int:
        frames = self._structure_chip_frames()
        if not frames:
            return 0
        strip_left = self.structure_strip.winfo_rootx()
        strip_right = strip_left + self.structure_strip.winfo_width()
        if x_root < strip_left:
            return 0
        if x_root >= strip_right:
            return len(self._tokens)

        for i, child in enumerate(frames):
            x1 = child.winfo_rootx()
            x2 = x1 + child.winfo_width()
            if x_root <= x2:
                mid = (x1 + x2) // 2
                return i if x_root < mid else i + 1
        return len(self._tokens)

    def _point_in_structure_strip(self, x_root: int, y_root: int) -> bool:
        x1 = self.structure_strip.winfo_rootx()
        y1 = self.structure_strip.winfo_rooty()
        x2 = x1 + self.structure_strip.winfo_width()
        y2 = y1 + self.structure_strip.winfo_height()
        return x1 <= x_root <= x2 and y1 <= y_root <= y2

    def _install_drag_bindings(self) -> None:
        if self._motion_bind:
            return
        root = self.winfo_toplevel()
        self._drag_moved = False
        self._motion_bind = root.bind("<B1-Motion>", self._on_drag_motion, add="+")
        self._release_bind = root.bind("<ButtonRelease-1>", self._on_drag_release, add="+")

    def _uninstall_drag_bindings(self) -> None:
        root = self.winfo_toplevel()
        if self._motion_bind:
            root.unbind("<B1-Motion>", self._motion_bind)
            self._motion_bind = None
        if self._release_bind:
            root.unbind("<ButtonRelease-1>", self._release_bind)
            self._release_bind = None

    def _ghost_place(self, event) -> None:
        if not self._drag_ghost:
            return
        root = self.winfo_toplevel()
        x = event.x_root - root.winfo_rootx() + self._ghost_dx
        y = event.y_root - root.winfo_rooty() + self._ghost_dy
        self._drag_ghost.place(x=x, y=y)

    def _show_ghost(self, event, text: str) -> None:
        root = self.winfo_toplevel()
        if self._drag_ghost:
            self._drag_ghost.destroy()
        self._drag_ghost = ctk.CTkLabel(
            root,
            text=text,
            fg_color=("#c9b8e0", "#4a3566"),
            text_color=("gray10", "gray95"),
            corner_radius=8,
            padx=12,
            pady=8,
            font=ctk.CTkFont(size=13, weight="bold"),
        )
        self._ghost_place(event)
        self._drag_ghost.lift()

    def _move_ghost(self, event) -> None:
        self._ghost_place(event)

    def _hide_ghost(self) -> None:
        if self._drag_ghost:
            self._drag_ghost.destroy()
            self._drag_ghost = None

    def _update_insert_marker(self) -> None:
        if self._insert_idx is None:
            if self._insert_marker:
                self._insert_marker.place_forget()
            return
        if self._insert_marker is None:
            self._insert_marker = ctk.CTkFrame(
                self.structure_strip,
                width=4,
                corner_radius=2,
                fg_color=("#8e5ec9", "#b794f0"),
            )
        frames = self._structure_chip_frames()
        strip_y = 10
        height = max(self.structure_strip.winfo_height() - 20, 28)

        if not frames:
            x = 12
        elif self._insert_idx <= 0:
            x = max(frames[0].winfo_x() - 6, 6)
        elif self._insert_idx >= len(frames):
            last = frames[-1]
            x = last.winfo_x() + last.winfo_width() + 4
        else:
            target = frames[self._insert_idx]
            x = max(target.winfo_x() - 6, 6)

        self._insert_marker.place(x=x, y=strip_y, height=height)
        self._insert_marker.lift()

    def _begin_structure_drag(self, event, token_idx: int, token: str) -> str:
        if event.widget.winfo_class() == "CTkButton":
            return "break"
        self._drag_from_idx = token_idx
        self._drag_palette_token = None
        self._insert_idx = token_idx
        self._drag_start_x = event.x_root
        self._drag_start_y = event.y_root
        self._install_drag_bindings()
        self._show_ghost(event, f"⠿ {token_label(token)}")
        w = event.widget
        while w is not None and not isinstance(w, ctk.CTkFrame):
            w = w.master
        if isinstance(w, ctk.CTkFrame):
            w.configure(fg_color=("gray55", "gray38"))
        return "break"

    def _begin_palette_drag(self, event, token: str, label: str) -> None:
        self._drag_palette_token = token
        self._drag_from_idx = None
        self._insert_idx = len(self._tokens)
        self._drag_start_x = event.x_root
        self._drag_start_y = event.y_root
        self._install_drag_bindings()
        self._show_ghost(event, label)

    def _on_drag_motion(self, event) -> None:
        if self._drag_from_idx is None and not self._drag_palette_token:
            return
        if (
            abs(event.x_root - self._drag_start_x) > 4
            or abs(event.y_root - self._drag_start_y) > 4
        ):
            self._drag_moved = True
        self._move_ghost(event)
        if self._point_in_structure_strip(event.x_root, event.y_root):
            self._insert_idx = self._insert_index_at_x(event.x_root)
            self.structure_strip.configure(fg_color=("gray88", "gray16"))
        else:
            self._insert_idx = None
            self.structure_strip.configure(fg_color=("gray92", "gray18"))
        self._update_insert_marker()

    def _move_structure_token(self, from_idx: int, to_idx: int) -> None:
        if from_idx < 0 or from_idx >= len(self._tokens):
            return
        to_idx = max(0, min(to_idx, len(self._tokens)))
        if from_idx == to_idx or from_idx + 1 == to_idx:
            return
        token = self._tokens.pop(from_idx)
        if to_idx > from_idx:
            to_idx -= 1
        self._tokens.insert(to_idx, token)

    def _insert_palette_token(self, token: str, at: int) -> None:
        if not is_structure_token(token):
            return
        at = max(0, min(at, len(self._tokens)))
        self._tokens.insert(at, token)
        self._tokens = tokens_only(
            normalize_structure_tokens(self._tokens, self._separator)
        )

    def _on_drag_release(self, event) -> None:
        if self._drag_from_idx is None and not self._drag_palette_token:
            return

        over_strip = self._point_in_structure_strip(event.x_root, event.y_root)

        if self._drag_from_idx is not None and over_strip:
            target = self._insert_index_at_x(event.x_root)
            self._move_structure_token(self._drag_from_idx, target)
        elif self._drag_palette_token and over_strip:
            target = self._insert_index_at_x(event.x_root)
            self._insert_palette_token(self._drag_palette_token, target)
        elif self._drag_palette_token and not over_strip:
            if not self._drag_moved:
                self._append_token(self._drag_palette_token)

        self._drag_from_idx = None
        self._drag_palette_token = None
        self._insert_idx = None
        self._hide_ghost()
        if self._insert_marker:
            self._insert_marker.place_forget()
        self.structure_strip.configure(fg_color=("gray92", "gray18"))
        self._uninstall_drag_bindings()
        self._tokens = tokens_only(
            normalize_structure_tokens(self._tokens, self._separator)
        )
        self._render_structure()
        self._notify()

    def _render_structure(self) -> None:
        marker = self._insert_marker
        for child in self.structure_strip.winfo_children():
            if child is marker:
                continue
            child.destroy()

        for token_idx, token in enumerate(self._tokens):
            if token_idx > 0:
                ctk.CTkLabel(
                    self.structure_strip,
                    text=self._separator if self._separator != " " else "␣",
                    font=ctk.CTkFont(size=14, weight="bold"),
                    text_color=("gray50", "gray55"),
                ).pack(side="left", padx=2)

            dragging = self._drag_from_idx == token_idx
            chip = ctk.CTkFrame(
                self.structure_strip,
                fg_color=("gray55", "gray38") if dragging else ("gray78", "gray28"),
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
                    lambda e, i=token_idx, t=token: self._begin_structure_drag(e, i, t),
                )

        if marker and marker.winfo_exists():
            marker.lift()
        self.update_idletasks()
        self._update_insert_marker()