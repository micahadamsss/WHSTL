from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class GameTagPart:
    label: str = ""
    value: str = ""

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> GameTagPart:
        if not data:
            return cls()
        return cls(
            label=str(data.get("label", "")),
            value=str(data.get("value", "")),
        )

    def to_dict(self) -> dict[str, str]:
        return {"label": self.label, "value": self.value}


def default_game_tag_parts() -> list[GameTagPart]:
    return [
        GameTagPart(label="Season", value="2627"),
        GameTagPart(label="Team code", value="MBB"),
        GameTagPart(label="Connector", value="vs"),
        GameTagPart(label="Opponent", value=""),
    ]


def normalize_game_tag_parts(raw: list[dict[str, Any]] | None) -> list[GameTagPart]:
    if not raw:
        return default_game_tag_parts()
    parts = [GameTagPart.from_dict(item) for item in raw if isinstance(item, dict)]
    return parts or default_game_tag_parts()


def migrate_legacy_game_tag_fields(data: dict[str, Any]) -> list[GameTagPart]:
    if data.get("game_tag_parts"):
        return normalize_game_tag_parts(data.get("game_tag_parts"))

    legacy_tag = str(data.get("game_tag", "")).strip()
    if legacy_tag and not any(
        data.get(key)
        for key in (
            "game_tag_season",
            "game_tag_team_code",
            "game_tag_vs_at",
            "game_tag_opponent",
        )
    ):
        return [GameTagPart(label="Game tag", value=legacy_tag)]

    return [
        GameTagPart(label="Season", value=str(data.get("game_tag_season", "2627"))),
        GameTagPart(label="Team code", value=str(data.get("game_tag_team_code", "MBB"))),
        GameTagPart(label="Connector", value=str(data.get("game_tag_vs_at", "vs"))),
        GameTagPart(label="Opponent", value=str(data.get("game_tag_opponent", ""))),
    ]


def build_game_tag_from_parts(parts: list[GameTagPart]) -> str:
    return "".join(part.value.strip() for part in parts)
