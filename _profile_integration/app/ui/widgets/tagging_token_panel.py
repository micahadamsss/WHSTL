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

TAG_BUTTON_COLUMNS = 4


class TaggingTokenPanel(ctk.CTkFrame):
    """Compact quick-pick tag buttons from the active naming profile."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_pick: Callable[[str, str], None] | None = None,
        on_game_tag_change: Callable[[str, bool], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.on_pick = on_pick
        self.on_game_tag_change = on_game_tag_change
        self._game_tag_entry: ctk.CTkEntry | None = None
        self._game_tag_loading = False
        self.grid_columnconfigure(0, weight=1)

        self._content = ctk.CTkFrame(self, fg_color="transparent")
        self._content.grid(row=0, column=0, sticky="ew")
        self._content.grid_columnconfigure(0, weight=1)

        self._clear_btn_row = ctk.CTkFrame(self, fg_color="transparent")
        self._clear_btn_row.grid(row=1, column=0, sticky="ew", padx=4, pady=(4, 8))
        ctk.CTkButton(
            self._clear_btn_row,
            text="Clear all tags",
            width=120,
            height=26,
            font=ctk.CTkFont(size=12),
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
        block = ctk.CTkFrame(self._content, fg_color="transparent")
        block.grid(row=row, column=0, sticky="ew", padx=4, pady=(0, 6))
        block.grid_columnconfigure(1, weight=1)
        ctk.CTkLabel(
            block,
            text="Game tag",
            font=ctk.CTkFont(size=13, weight="bold"),
            anchor="w",
            width=78,
        ).grid(row=0, column=0, sticky="w", padx=(4, 6), pady=4)
        self._game_tag_loading = True
        self._game_tag_entry = ctk.CTkEntry(block, height=28, placeholder_text="Prefix")
        self._game_tag_entry.grid(row=0, column=1, sticky="ew", padx=(0, 4), pady=4)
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
        block = ctk.CTkFrame(self._content, fg_color="transparent")
        block.grid(row=row, column=0, sticky="ew", padx=4, pady=(0, 4))
        block.grid_columnconfigure(0, weight=1)
        label = title or SLOT_TITLES.get(slot_key, slot_key)

        title_row = ctk.CTkFrame(block, fg_color="transparent")
        title_row.grid(row=0, column=0, sticky="ew")
        title_row.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            title_row,
            text=label,
            font=ctk.CTkFont(size=13, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=4)
        ctk.CTkButton(
            title_row,
            text="Clear",
            width=52,
            height=22,
            font=ctk.CTkFont(size=11),
            fg_color=("gray80", "gray35"),
            command=lambda k=slot_key: self._clear_slot(k),
        ).grid(row=0, column=1, sticky="e", padx=4)

        wrap = ctk.CTkFrame(block, fg_color="transparent")
        wrap.grid(row=1, column=0, sticky="ew", padx=2, pady=(2, 0))
        for col in range(TAG_BUTTON_COLUMNS):
            wrap.grid_columnconfigure(col, weight=1, uniform="tagcol")

        if not values:
            ctk.CTkLabel(
                wrap,
                text="(Tagging Setup)",
                font=ctk.CTkFont(size=11),
                text_color=("gray40", "gray60"),
            ).grid(row=0, column=0, columnspan=TAG_BUTTON_COLUMNS, sticky="w", padx=4)
        else:
            for index, value in enumerate(values):
                r, c = divmod(index, TAG_BUTTON_COLUMNS)
                ctk.CTkButton(
                    wrap,
                    text=value,
                    height=26,
                    font=ctk.CTkFont(size=12),
                    anchor="center",
                    fg_color=("gray80", "gray30"),
                    command=lambda k=slot_key, v=value: self._picked(k, v),
                ).grid(row=r, column=c, sticky="ew", padx=2, pady=2)
        return row + 1

    def _clear_slot(self, slot_key: str) -> None:
        if self.on_pick:
            self.on_pick(slot_key, CLEAR_ALL_SLOT)

    def _picked(self, slot_key: str, value: str) -> None:
        if self.on_pick:
            self.on_pick(slot_key, value)