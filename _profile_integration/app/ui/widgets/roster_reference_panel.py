from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import ClientProfile, TeamConfig
from app.core.roster import RosterPlayer, normalize_jersey_number


class _RosterSide(ctk.CTkFrame):
    def __init__(self, master, title: str, team: TeamConfig, on_change, **kwargs):
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self._rows: list[tuple[ctk.CTkEntry, ctk.CTkEntry, ctk.CTkButton]] = []
        self.grid_columnconfigure(1, weight=1)

        head = ctk.CTkFrame(self, fg_color="transparent")
        head.grid(row=0, column=0, columnspan=3, sticky="ew", padx=8, pady=(8, 4))
        head.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(head, text=title, font=ctk.CTkFont(size=15, weight="bold")).grid(
            row=0, column=0, sticky="w"
        )
        ctk.CTkButton(head, text="Add", width=64, command=self._add_row).grid(row=0, column=1)

        ctk.CTkLabel(self, text="#").grid(row=1, column=0, padx=8)
        ctk.CTkLabel(self, text="Last name").grid(row=1, column=1, sticky="w")

        self.list_frame = ctk.CTkFrame(self, fg_color="transparent")
        self.list_frame.grid(row=2, column=0, columnspan=3, sticky="ew", padx=8, pady=(4, 12))
        self.list_frame.grid_columnconfigure(1, weight=1)
        self.apply_team(team, notify=False)

    def apply_team(self, team: TeamConfig, notify: bool = True) -> None:
        for _a, _b, btn in self._rows:
            btn.destroy()
        self._rows.clear()
        players = team.players or []
        for player in players:
            self._add_row(player.number, player.last_name, notify=False)
        if not players:
            self._add_row(notify=False)
        if notify:
            self._notify()

    def collect_team(self) -> TeamConfig:
        players: list[RosterPlayer] = []
        for num_e, name_e, _ in self._rows:
            number = normalize_jersey_number(num_e.get())
            last_name = name_e.get().strip().upper()
            if number or last_name:
                players.append(RosterPlayer(number=number, last_name=last_name))
        return TeamConfig(players=players, name="", primary_color="", secondary_color="")

    def roster_last_names(self) -> list[str]:
        return [p.last_name for p in self.collect_team().players if p.last_name]

    def roster_numbers(self) -> list[str]:
        return [p.number for p in self.collect_team().players if p.number]

    def _add_row(self, number: str = "", last_name: str = "", notify: bool = True) -> None:
        idx = len(self._rows)
        num_e = ctk.CTkEntry(self.list_frame, width=56, placeholder_text="3")
        num_e.grid(row=idx, column=0, padx=(0, 6), pady=2)
        if number:
            num_e.insert(0, number)
        name_e = ctk.CTkEntry(self.list_frame, placeholder_text="Last name")
        name_e.grid(row=idx, column=1, sticky="ew", padx=(0, 6), pady=2)
        if last_name:
            name_e.insert(0, last_name)
        rm = ctk.CTkButton(self.list_frame, text="Remove", width=72, height=28)
        rm.grid(row=idx, column=2, pady=2)
        rm.configure(command=lambda: self._remove_row(num_e, name_e, rm))
        for e in (num_e, name_e):
            e.bind("<KeyRelease>", lambda _e: self._notify())
        self._rows.append((num_e, name_e, rm))
        if notify:
            self._notify()

    def _remove_row(self, num_e, name_e, rm) -> None:
        if len(self._rows) <= 1:
            return
        self._rows = [r for r in self._rows if r[0] is not num_e]
        num_e.destroy()
        name_e.destroy()
        rm.destroy()
        for i, (n, na, b) in enumerate(self._rows):
            n.grid(row=i, column=0, padx=(0, 6), pady=2)
            na.grid(row=i, column=1, sticky="ew", padx=(0, 6), pady=2)
            b.grid(row=i, column=2, pady=2)
        self._notify()

    def _notify(self) -> None:
        if self.on_change:
            self.on_change()


class RosterReferencePanel(ctk.CTkFrame):
    """Home / away jersey → last name (for filename slots and AI relabel)."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        profile: ClientProfile,
        on_change: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self.grid_columnconfigure(0, weight=1)
        self.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            self,
            text="Jersey rosters",
            font=ctk.CTkFont(size=18, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, columnspan=2, sticky="w", padx=20, pady=(16, 4))

        ctk.CTkLabel(
            self,
            text="Number → last name for each side. Import these into filename token lists below.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
        ).grid(row=1, column=0, columnspan=2, sticky="ew", padx=20, pady=(0, 12))

        self.home_side = _RosterSide(
            self, "Home", profile.home, on_change=self._notify
        )
        self.home_side.grid(row=2, column=0, sticky="nsew", padx=(8, 4), pady=(0, 12))

        self.away_side = _RosterSide(
            self, "Away", profile.away, on_change=self._notify
        )
        self.away_side.grid(row=2, column=1, sticky="nsew", padx=(4, 8), pady=(0, 12))

    def apply_profile(self, profile: ClientProfile) -> None:
        self.home_side.apply_team(profile.home, notify=False)
        self.away_side.apply_team(profile.away, notify=False)

    def apply_to_profile(self, profile: ClientProfile) -> None:
        home = self.home_side.collect_team()
        away = self.away_side.collect_team()
        profile.home = TeamConfig(
            name=profile.home.name,
            primary_color=profile.home.primary_color,
            secondary_color=profile.home.secondary_color,
            players=home.players,
        )
        profile.away = TeamConfig(
            name=profile.away.name,
            primary_color=profile.away.primary_color,
            secondary_color=profile.away.secondary_color,
            players=away.players,
        )

    def roster_last_names(self) -> list[str]:
        return self.home_side.roster_last_names() + self.away_side.roster_last_names()

    def roster_numbers(self) -> list[str]:
        return self.home_side.roster_numbers() + self.away_side.roster_numbers()

    def _notify(self) -> None:
        if self.on_change:
            self.on_change()
