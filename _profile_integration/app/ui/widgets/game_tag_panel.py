from __future__ import annotations

import customtkinter as ctk

from app.core.game_tag import GameTagPart, build_game_tag_from_parts, default_game_tag_parts


class GameTagPanel(ctk.CTkFrame):
    """Single editable game tag string used as the [GameTag] token in filenames."""

    def __init__(self, master: ctk.CTkBaseClass, on_change=None, **kwargs) -> None:
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            self,
            text="Game tag",
            font=ctk.CTkFont(size=18, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=20, pady=(16, 8))

        ctk.CTkLabel(
            self,
            text="One string for the start of each clip name (no spaces).",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
        ).grid(row=1, column=0, sticky="w", padx=20, pady=(0, 8))

        self.tag_entry = ctk.CTkEntry(self, placeholder_text="2627MBBvsMSU")
        self.tag_entry.grid(row=2, column=0, sticky="ew", padx=20, pady=(0, 8))
        self.tag_entry.bind("<KeyRelease>", lambda _event: self._notify_change())

        ctk.CTkLabel(
            self,
            text="Example: 2627MBBvsMSU_",
            font=ctk.CTkFont(size=13),
            text_color=("gray30", "gray70"),
            anchor="w",
        ).grid(row=3, column=0, sticky="w", padx=20, pady=(4, 16))

        self.load_parts(default_game_tag_parts(), notify=False)

    def load_parts(self, parts: list[GameTagPart], notify: bool = True) -> None:
        tag = build_game_tag_from_parts(parts)
        self.load_tag(tag, notify=notify)

    def load_tag(self, tag: str, notify: bool = True) -> None:
        self.tag_entry.delete(0, "end")
        if tag:
            self.tag_entry.insert(0, tag)
        self._notify_change(notify=notify)

    def get_tag(self) -> str:
        return self.tag_entry.get().strip()

    def collect_parts(self) -> list[GameTagPart]:
        value = self.get_tag()
        if not value:
            return default_game_tag_parts()
        return [GameTagPart(label="Game tag", value=value)]

    def _notify_change(self, notify: bool = True) -> None:
        if notify and self.on_change:
            self.on_change()
