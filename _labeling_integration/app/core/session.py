from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

DEFAULT_NAMING_TEMPLATE = "[GameTag]_[Period]_[Number] [Player]_[Action]"

NAMING_TOKENS = (
    ("[GameTag]", "Game identifier (e.g. 2627MBBvsUSC)"),
    ("[Period]", "When in the game (e.g. 1H, 2H, PRE)"),
    ("[Home]", "Home team name"),
    ("[Away]", "Away team name"),
    ("[Player]", "Identified player"),
    ("[Action]", "Play type (e.g. 3PTR, DUNK)"),
    ("[Number]", "Jersey number"),
)

PREVIEW_SAMPLE = {
    "[GameTag]": "2627MBBvsUSC",
    "[Period]": "2H",
    "[Home]": "Eagles",
    "[Away]": "Hawks",
    "[Player]": "WEST",
    "[Action]": "3PTR",
    "[Number]": "03",
}


@dataclass
class TeamConfig:
    name: str = ""
    primary_color: str = ""
    secondary_color: str = ""
    roster: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> TeamConfig:
        if not data:
            return cls()
        return cls(
            name=str(data.get("name", "")),
            primary_color=str(data.get("primary_color", "")),
            secondary_color=str(data.get("secondary_color", "")),
            roster=[str(player) for player in data.get("roster", [])],
        )


@dataclass
class SessionConfig:
    home: TeamConfig = field(default_factory=TeamConfig)
    away: TeamConfig = field(default_factory=TeamConfig)
    naming_template: str = DEFAULT_NAMING_TEMPLATE
    game_tag: str = ""
    labeling_guide_path: str = ""
    labeling_guide_text: str = ""

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> SessionConfig:
        if not data:
            return cls()
        return cls(
            home=TeamConfig.from_dict(data.get("home")),
            away=TeamConfig.from_dict(data.get("away")),
            naming_template=str(
                data.get("naming_template", DEFAULT_NAMING_TEMPLATE)
            ),
            game_tag=str(data.get("game_tag", "")),
            labeling_guide_path=str(data.get("labeling_guide_path", "")),
            labeling_guide_text=str(data.get("labeling_guide_text", "")),
        )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def preview_filename(self, template: str | None = None) -> str:
        """Render a sample filename from the naming template."""
        text = template if template is not None else self.naming_template
        replacements = dict(PREVIEW_SAMPLE)
        replacements["[GameTag]"] = self.game_tag or PREVIEW_SAMPLE["[GameTag]"]
        replacements["[Home]"] = self.home.name or PREVIEW_SAMPLE["[Home]"]
        replacements["[Away]"] = self.away.name or PREVIEW_SAMPLE["[Away]"]
        for token, sample in replacements.items():
            text = text.replace(token, sample)
        if not text.lower().endswith(".mp4"):
            text += ".mp4"
        return text
