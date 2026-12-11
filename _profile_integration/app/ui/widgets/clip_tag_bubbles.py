from __future__ import annotations

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.tagging_draft import normalize_clip_picks
from app.ui.theme_tokens import MIST_MUTED, PILL_SIGNAL_BG, SIGNAL, ctk_pair

_BUBBLE_COLORS: dict[str, tuple[str, str]] = {
    "game": ("#2d2440", "#c9b8e8"),
    "period": ("#1e2a3a", "#93c5fd"),
    "player": ("#1a2e2a", "#6ee7b7"),
    "action": ("#2e2418", "#f5c65d"),
    "shot_ranking": ("#2a1e2e", "#f0abfc"),
    "misc": ("#1f2430", "#a8b4ff"),
}


class ClipTagBubblesStrip(ctk.CTkFrame):
    """Live tag chips for the current clip (order applied, not filename structure)."""

    def __init__(self, master: ctk.CTkBaseClass, **kwargs) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.grid_columnconfigure(0, weight=1)
        self._row = ctk.CTkFrame(self, fg_color="transparent")
        self._row.grid(row=0, column=0, sticky="ew")
        self._show_placeholder()

    def _show_placeholder(self) -> None:
        ctk.CTkLabel(
            self._row,
            text="Tags appear here as you apply them",
            font=ctk.CTkFont(size=12),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
        ).pack(side="left", padx=4, pady=4)

    def _clear(self) -> None:
        for child in self._row.winfo_children():
            child.destroy()

    def _add_bubble(self, label: str, *, kind: str = "misc") -> None:
        fg, text = _BUBBLE_COLORS.get(kind, _BUBBLE_COLORS["misc"])
        pill = ctk.CTkFrame(
            self._row,
            fg_color=fg,
            corner_radius=1000,
            border_width=1,
            border_color=ctk_pair(PILL_SIGNAL_BG),
        )
        pill.pack(side="left", padx=4, pady=4)
        ctk.CTkLabel(
            pill,
            text=label,
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=text,
        ).pack(padx=12, pady=4)

    def update_from(self, profile: ClientProfile, picks: dict) -> None:
        self._clear()
        normalized = normalize_clip_picks(picks)
        game = profile.build_game_tag().strip()
        if game:
            self._add_bubble(game, kind="game")

        period = str(normalized.get("period", "") or "").strip()
        if period:
            self._add_bubble(period, kind="period")

        player = str(normalized.get("player", "") or "").strip()
        if player:
            self._add_bubble(player, kind="player")

        action = str(normalized.get("action", "") or "").strip()
        if action:
            self._add_bubble(action, kind="action")

        shot = str(normalized.get("shot_ranking", "") or "").strip()
        if shot:
            self._add_bubble(shot, kind="shot_ranking")

        misc_keys = sorted(
            k for k in normalized if k.startswith("misc:") and str(normalized[k]).strip()
        )
        for key in misc_keys:
            value = str(normalized[key]).strip()
            self._add_bubble(value, kind="misc")

        if not self._row.winfo_children():
            self._show_placeholder()