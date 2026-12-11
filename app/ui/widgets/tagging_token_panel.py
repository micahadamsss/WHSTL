from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.custom_tags import misc_pick_key
from app.core.tagging_draft import CLEAR_ALL_SLOT

SLOT_TITLES = {
    "period": "Period",
    "player": "Player",
    "number": "Player",
    "last_name": "Player",
    "action": "Action",
    "shot_ranking": "Shot Ranking",
}


class TaggingTokenPanel(ctk.CTkScrollableFrame):
    """Quick-pick tag buttons from the active naming profile."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_pick: Callable[[str, str], None] | None = None,
        on_game_tag_change: Callable[[str, bool], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.on_pick = on_pick
        self.on_game_tag_change = on_game_tag_change
        self._game_tag_entry: ctk.CTkEntry | None = None
        self._game_tag_loading = False
        self.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            self,
            text="Tag buttons",
            font=ctk.CTkFont(size=18, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=12, pady=(12, 4))

        ctk.CTkLabel(
            self,
            text="Pick Player, then Action; repeat for the next pair. Period & shot ranking apply once.",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
            wraplength=240,
            justify="left",
        ).grid(row=1, column=0, sticky="ew", padx=12, pady=(0, 8))

        self._content = ctk.CTkFrame(self, fg_color="transparent")
        self._content.grid(row=2, column=0, sticky="ew")
        self._content.grid_columnconfigure(0, weight=1)

        self._clear_btn_row = ctk.CTkFrame(self, fg_color="transparent")
        self._clear_btn_row.grid(row=3, column=0, sticky="ew", padx=12, pady=(8, 16))
        ctk.CTkButton(
            self._clear_btn_row,
            text="Clear all tags",
            width=160,
            fg_color=("gray75", "gray30"),
            command=self._clear_all,
        ).pack(anchor="w")

    def _clear_all(self) -> None:
        if self.on_pick:
            self.on_pick("__clear__", "")

    def _clear_content(self) -> None:
        for child in self._content.winfo_children():
            child.destroy()

    def load_profile(self, profile: ClientProfile) -> None:
        self._clear_content()
        row = 0
        row = self._add_game_tag_section(row, profile)

        if profile.uses_naming_slot("period"):
            row = self._add_slot_section(
                row, "period", profile.button_values_for_slot("period")
            )
        if profile.uses_naming_slot("player"):
            row = self._add_slot_section(
                row, "player", profile.button_values_for_slot("player")
            )
        if profile.uses_naming_slot("action"):
            row = self._add_slot_section(
                row, "action", profile.button_values_for_slot("action")
            )
        if profile.uses_naming_slot("shot_ranking"):
            row = self._add_slot_section(
                row, "shot_ranking", profile.button_values_for_slot("shot_ranking")
            )
        for group_name, values in profile.custom_tag_groups.items():
            row = self._add_slot_section(
                row, misc_pick_key(group_name), values, title=group_name
            )

    def _add_game_tag_section(self, row: int, profile: ClientProfile) -> int:
        block = ctk.CTkFrame(self._content)
        block.grid(row=row, column=0, sticky="ew", padx=8, pady=(0, 10))
        block.grid_columnconfigure(0, weight=1)
        title_row = ctk.CTkFrame(block, fg_color="transparent")
        title_row.grid(row=0, column=0, sticky="ew", padx=8, pady=(10, 6))
        title_row.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            title_row,
            text="Game Tag",
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w")
        ctk.CTkLabel(
            block,
            text="Edits apply to this session and update the filename preview.",
            font=ctk.CTkFont(size=11),
            text_color=("gray40", "gray60"),
            anchor="w",
            wraplength=220,
        ).grid(row=1, column=0, sticky="w", padx=8, pady=(0, 4))

        self._game_tag_loading = True
        self._game_tag_entry = ctk.CTkEntry(
            block, placeholder_text="e.g. 2627MBBvsDEP_"
        )
        self._game_tag_entry.grid(row=2, column=0, sticky="ew", padx=8, pady=(0, 10))
        tag = profile.build_game_tag()
        if tag:
            self._game_tag_entry.insert(0, tag)
        self._game_tag_entry.bind("<KeyRelease>", self._on_game_tag_key)
        self._game_tag_entry.bind("<FocusOut>", self._on_game_tag_focus_out)
        self._game_tag_loading = False
        return row + 1

    def _emit_game_tag(self, *, persist: bool) -> None:
        if self._game_tag_loading or not self._game_tag_entry or not self.on_game_tag_change:
            return
        self.on_game_tag_change(self._game_tag_entry.get().strip(), persist)

    def _on_game_tag_key(self, _event=None) -> None:
        self._emit_game_tag(persist=False)

    def _on_game_tag_focus_out(self, _event=None) -> None:
        self._emit_game_tag(persist=True)

    def _add_slot_section(
        self,
        row: int,
        slot_key: str,
        values: list[str],
        *,
        title: str | None = None,
    ) -> int:
        block = ctk.CTkFrame(self._content)
        block.grid(row=row, column=0, sticky="ew", padx=8, pady=(0, 10))
        block.grid_columnconfigure(0, weight=1)
        label = title or SLOT_TITLES.get(slot_key, slot_key)

        title_row = ctk.CTkFrame(block, fg_color="transparent")
        title_row.grid(row=0, column=0, sticky="ew", padx=8, pady=(10, 6))
        title_row.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            title_row, text=label, font=ctk.CTkFont(size=15, weight="bold"), anchor="w"
        ).grid(row=0, column=0, sticky="w")
        ctk.CTkButton(
            title_row,
            text="Clear",
            width=56,
            height=24,
            font=ctk.CTkFont(size=12),
            fg_color=("gray80", "gray35"),
            command=lambda k=slot_key: self._clear_slot(k),
        ).grid(row=0, column=1, sticky="e")

        wrap = ctk.CTkFrame(block, fg_color="transparent")
        wrap.grid(row=1, column=0, sticky="ew", padx=8, pady=(0, 10))
        empty_msg = {
            "player": "(none — Tagging Setup → Player)",
            "action": "(none — Tagging Setup → Action, or Save to pull guide labels)",
            "period": "(none — Tagging Setup → Period)",
            "shot_ranking": "(none — Tagging Setup → Shot Ranking)",
        }.get(slot_key, "(none — Tagging Setup)")
        if not values:
            ctk.CTkLabel(
                wrap,
                text=empty_msg,
                font=ctk.CTkFont(size=12),
                text_color=("gray40", "gray60"),
            ).pack(anchor="w", padx=4)
        else:
            for value in values:
                ctk.CTkButton(
                    wrap,
                    text=value,
                    height=28,
                    anchor="w",
                    fg_color=("gray80", "gray30"),
                    command=lambda k=slot_key, v=value: self._picked(k, v),
                ).pack(fill="x", padx=2, pady=2)
        return row + 1

    def _clear_slot(self, slot_key: str) -> None:
        if self.on_pick:
            self.on_pick(slot_key, CLEAR_ALL_SLOT)

    def _picked(self, slot_key: str, value: str) -> None:
        if self.on_pick:
            self.on_pick(slot_key, value)