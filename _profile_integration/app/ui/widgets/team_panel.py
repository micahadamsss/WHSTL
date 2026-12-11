from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import TeamConfig
from app.core.roster import RosterPlayer, normalize_jersey_number


class TeamPanel(ctk.CTkFrame):
    """Team name, colors, and roster rows linking jersey number to last name."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        title: str,
        team: TeamConfig,
        on_change: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.team = team
        self.on_change = on_change
        self._player_rows: list[tuple[ctk.CTkEntry, ctk.CTkEntry, ctk.CTkButton]] = []

        self.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            self,
            text=title,
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, columnspan=3, sticky="w", padx=20, pady=(20, 12))

        ctk.CTkLabel(self, text="Team name", anchor="w").grid(
            row=1, column=0, sticky="w", padx=20, pady=(0, 6)
        )
        self.name_entry = ctk.CTkEntry(self)
        self.name_entry.grid(row=1, column=1, columnspan=2, sticky="ew", padx=(0, 20), pady=(0, 6))
        self.name_entry.bind("<KeyRelease>", lambda _e: self._notify())

        ctk.CTkLabel(self, text="Primary color", anchor="w").grid(
            row=2, column=0, sticky="w", padx=20, pady=(0, 6)
        )
        self.primary_entry = ctk.CTkEntry(self, placeholder_text="e.g. purple")
        self.primary_entry.grid(row=2, column=1, columnspan=2, sticky="ew", padx=(0, 20), pady=(0, 6))
        self.primary_entry.bind("<KeyRelease>", lambda _e: self._notify())

        ctk.CTkLabel(self, text="Secondary color", anchor="w").grid(
            row=3, column=0, sticky="w", padx=20, pady=(0, 6)
        )
        self.secondary_entry = ctk.CTkEntry(self, placeholder_text="e.g. white")
        self.secondary_entry.grid(row=3, column=1, columnspan=2, sticky="ew", padx=(0, 20), pady=(0, 6))
        self.secondary_entry.bind("<KeyRelease>", lambda _e: self._notify())

        roster_header = ctk.CTkFrame(self, fg_color="transparent")
        roster_header.grid(row=4, column=0, columnspan=3, sticky="ew", padx=12, pady=(12, 4))
        roster_header.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            roster_header,
            text="Roster (number → last name)",
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=8)
        ctk.CTkButton(
            roster_header, text="Add player", width=100, command=self._add_player_row
        ).grid(row=0, column=1, padx=8)

        ctk.CTkLabel(self, text="Number", anchor="w").grid(
            row=5, column=0, sticky="w", padx=20, pady=(0, 4)
        )
        ctk.CTkLabel(self, text="Last name", anchor="w").grid(
            row=5, column=1, sticky="w", pady=(0, 4)
        )

        self.players_frame = ctk.CTkFrame(self, fg_color="transparent")
        self.players_frame.grid(row=6, column=0, columnspan=3, sticky="ew", padx=12, pady=(0, 16))
        self.players_frame.grid_columnconfigure(1, weight=1)

        self.apply_team(self.team, notify=False)

    def apply_team(self, team: TeamConfig, notify: bool = True) -> None:
        self.team = team
        self.name_entry.delete(0, "end")
        self.name_entry.insert(0, team.name)
        self.primary_entry.delete(0, "end")
        self.primary_entry.insert(0, team.primary_color)
        self.secondary_entry.delete(0, "end")
        self.secondary_entry.insert(0, team.secondary_color)

        for _num, _name, remove_btn in self._player_rows:
            remove_btn.destroy()
        self._player_rows.clear()

        players = team.players or []
        for player in players:
            self._add_player_row(player.number, player.last_name, notify=False)
        if not players:
            self._add_player_row(notify=False)

        if notify:
            self._notify()

    def collect_team(self) -> TeamConfig:
        players: list[RosterPlayer] = []
        for number_entry, name_entry, _btn in self._player_rows:
            number = normalize_jersey_number(number_entry.get())
            last_name = name_entry.get().strip().upper()
            if not number and not last_name:
                continue
            players.append(RosterPlayer(number=number, last_name=last_name))

        team = TeamConfig(
            name=self.name_entry.get().strip(),
            primary_color=self.primary_entry.get().strip(),
            secondary_color=self.secondary_entry.get().strip(),
            players=players,
        )
        self.team = team
        return team

    def roster_last_names(self) -> list[str]:
        return [p.last_name for p in self.collect_team().players if p.last_name]

    def roster_numbers(self) -> list[str]:
        return [p.number for p in self.collect_team().players if p.number]

    def _add_player_row(
        self,
        number: str = "",
        last_name: str = "",
        notify: bool = True,
    ) -> None:
        row_index = len(self._player_rows)
        number_entry = ctk.CTkEntry(self.players_frame, width=80, placeholder_text="3")
        number_entry.grid(row=row_index, column=0, sticky="w", padx=(8, 8), pady=3)
        if number:
            number_entry.insert(0, number)

        name_entry = ctk.CTkEntry(self.players_frame, placeholder_text="Last name")
        name_entry.grid(row=row_index, column=1, sticky="ew", padx=(0, 8), pady=3)
        if last_name:
            name_entry.insert(0, last_name)

        remove_btn = ctk.CTkButton(
            self.players_frame,
            text="Remove",
            width=72,
            height=28,
            fg_color=("gray75", "gray30"),
            hover_color=("gray65", "gray40"),
            text_color=("gray10", "gray90"),
        )
        remove_btn.grid(row=row_index, column=2, padx=(0, 8), pady=3)
        remove_btn.configure(
            command=lambda: self._remove_player_row(number_entry, name_entry, remove_btn)
        )

        for entry in (number_entry, name_entry):
            entry.bind("<KeyRelease>", lambda _e: self._notify())

        self._player_rows.append((number_entry, name_entry, remove_btn))
        if notify:
            self._notify()

    def _remove_player_row(
        self,
        number_entry: ctk.CTkEntry,
        name_entry: ctk.CTkEntry,
        remove_btn: ctk.CTkButton,
    ) -> None:
        if len(self._player_rows) <= 1:
            return
        self._player_rows = [
            row for row in self._player_rows if row[0] is not number_entry
        ]
        number_entry.destroy()
        name_entry.destroy()
        remove_btn.destroy()
        self._relayout_player_rows()
        self._notify()

    def _relayout_player_rows(self) -> None:
        for index, (number_entry, name_entry, remove_btn) in enumerate(self._player_rows):
            number_entry.grid(row=index, column=0, sticky="w", padx=(8, 8), pady=3)
            name_entry.grid(row=index, column=1, sticky="ew", padx=(0, 8), pady=3)
            remove_btn.grid(row=index, column=2, padx=(0, 8), pady=3)

    def _notify(self) -> None:
        if self.on_change:
            self.on_change()
