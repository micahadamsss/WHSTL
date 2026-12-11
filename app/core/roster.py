from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


@dataclass
class RosterPlayer:
    number: str = ""
    last_name: str = ""

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> RosterPlayer:
        if not data:
            return cls()
        return cls(
            number=normalize_jersey_number(str(data.get("number", ""))),
            last_name=str(data.get("last_name", "")).strip().upper(),
        )

    def to_dict(self) -> dict[str, str]:
        return {
            "number": self.number,
            "last_name": self.last_name,
        }

    def display_line(self) -> str:
        if self.number and self.last_name:
            return f"{self.number} {self.last_name}"
        if self.last_name:
            return self.last_name
        return self.number


def normalize_jersey_number(number: str) -> str:
    text = str(number or "").strip()
    if not text:
        return ""
    if text.isdigit():
        return str(int(text))
    return text


def parse_legacy_roster_line(line: str) -> RosterPlayer:
    text = str(line or "").strip()
    if not text:
        return RosterPlayer()
    match = re.match(r"^(\d+)\s+(.+)$", text)
    if match:
        last = match.group(2).strip().split()[-1]
        return RosterPlayer(
            number=normalize_jersey_number(match.group(1)),
            last_name=last.upper(),
        )
    if text.isdigit():
        return RosterPlayer(number=normalize_jersey_number(text), last_name="")
    return RosterPlayer(number="", last_name=text.upper())


def migrate_roster_players(data: dict[str, Any] | None) -> list[RosterPlayer]:
    if not data:
        return []
    raw_players = data.get("players")
    if isinstance(raw_players, list) and raw_players:
        players = [
            RosterPlayer.from_dict(item)
            for item in raw_players
            if isinstance(item, dict)
        ]
        return [p for p in players if p.number or p.last_name]
    legacy = data.get("roster")
    if isinstance(legacy, list):
        return [
            parse_legacy_roster_line(str(line))
            for line in legacy
            if str(line).strip()
        ]
    return []


def players_to_legacy_roster(players: list[RosterPlayer]) -> list[str]:
    lines: list[str] = []
    for player in players:
        line = player.display_line().strip()
        if line:
            lines.append(line)
    return lines
