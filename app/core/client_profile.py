from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any
from uuid import uuid4

from app.core.basketball_catalog import (
    default_action_labels,
    normalize_action_labels,
)
from app.core.custom_tags import (
    custom_tag_token,
    normalize_custom_tag_groups,
    normalize_tag_hotkeys,
)
from app.core.filename_structure import (
    DEFAULT_FILENAME_SEPARATOR,
    NAMING_SLOT_KEYS,
    default_naming_slots,
    normalize_naming_slots,
    normalize_naming_template,
    normalize_tag_separator,
)
from app.core.tag_registry import template_uses_slot, tokens_from_template
from app.core.game_tag import (
    GameTagPart,
    build_game_tag_from_parts,
    default_game_tag_parts,
    migrate_legacy_game_tag_fields,
    normalize_game_tag_parts,
)
from app.core.roster import (
    RosterPlayer,
    migrate_roster_players,
    players_to_legacy_roster,
)

DEFAULT_NAMING_TEMPLATE = (
    "[GameTag]_[Period]_[Player]_[Action]_[ShotRanking]"
)
SPORT_BASKETBALL = "Basketball"

NAMING_TOKENS = (
    ("[GameTag]", "Game tag prefix for this session"),
    ("[Period]", "Period / half tag"),
    ("[Player]", "Player (e.g. 03 WEST)"),
    ("[Action]", "Action label in the filename"),
    ("[ShotRanking]", "Shot ranking"),
)


@dataclass
class TeamConfig:
    name: str = ""
    primary_color: str = ""
    secondary_color: str = ""
    players: list[RosterPlayer] = field(default_factory=list)
    roster: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.players and self.roster:
            self.players = migrate_roster_players({"roster": self.roster})
        self.roster = players_to_legacy_roster(self.players)

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> TeamConfig:
        if not data:
            return cls()
        players = migrate_roster_players(data)
        return cls(
            name=str(data.get("name", "")),
            primary_color=str(data.get("primary_color", "")),
            secondary_color=str(data.get("secondary_color", "")),
            players=players,
            roster=players_to_legacy_roster(players),
        )

    def player_for_number(self, number: str) -> RosterPlayer | None:
        from app.core.roster import normalize_jersey_number

        needle = normalize_jersey_number(number)
        if not needle:
            return None
        for player in self.players:
            if player.number == needle:
                return player
        return None

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "primary_color": self.primary_color,
            "secondary_color": self.secondary_color,
            "players": [player.to_dict() for player in self.players],
            "roster": players_to_legacy_roster(self.players),
        }


@dataclass
class ClientProfile:
    """Basketball sport profile — naming, rosters, and action labels."""

    id: str = ""
    profile_name: str = ""
    sport: str = SPORT_BASKETBALL
    home: TeamConfig = field(default_factory=TeamConfig)
    away: TeamConfig = field(default_factory=TeamConfig)
    naming_template: str = DEFAULT_NAMING_TEMPLATE
    filename_tag_separator: str = DEFAULT_FILENAME_SEPARATOR
    naming_slots: dict[str, list[str]] = field(default_factory=default_naming_slots)
    custom_tag_groups: dict[str, list[str]] = field(default_factory=dict)
    tag_hotkeys: dict[str, str] = field(default_factory=dict)
    game_tag: str = ""
    game_tag_parts: list[GameTagPart] = field(default_factory=default_game_tag_parts)
    action_labels: dict[str, str] = field(default_factory=default_action_labels)
    labeling_guide_path: str = ""
    labeling_guide_text: str = ""
    labeling_notes: str = ""

    def team_for_side(self, side: str) -> TeamConfig:
        return self.home if str(side).lower() == "home" else self.away

    def last_name_for(self, team: str, number: str) -> str:
        player = self.team_for_side(team).player_for_number(number)
        return player.last_name if player else ""

    def __post_init__(self) -> None:
        if not self.id:
            self.id = uuid4().hex[:12]
        self.sport = SPORT_BASKETBALL
        self.action_labels = normalize_action_labels(self.action_labels)
        self.naming_template = normalize_naming_template(self.naming_template)
        self.filename_tag_separator = normalize_tag_separator(self.filename_tag_separator)
        self.naming_slots = normalize_naming_slots(self.naming_slots)
        self.custom_tag_groups = normalize_custom_tag_groups(self.custom_tag_groups)
        self.tag_hotkeys = normalize_tag_hotkeys(self.tag_hotkeys)
        if not isinstance(self.game_tag_parts, list) or not self.game_tag_parts:
            self.game_tag_parts = normalize_game_tag_parts(None)
        else:
            self.game_tag_parts = [
                part if isinstance(part, GameTagPart) else GameTagPart.from_dict(part)
                for part in self.game_tag_parts
            ]

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> ClientProfile:
        if not data:
            return cls()

        action_labels = normalize_action_labels(data.get("action_labels"))
        game_tag_parts = migrate_legacy_game_tag_fields(data)

        profile = cls(
            id=str(data.get("id", "")) or uuid4().hex[:12],
            profile_name=str(data.get("profile_name", "")),
            sport=SPORT_BASKETBALL,
            home=TeamConfig.from_dict(data.get("home")),
            away=TeamConfig.from_dict(data.get("away")),
            naming_template=normalize_naming_template(
                str(data.get("naming_template", DEFAULT_NAMING_TEMPLATE))
            ),
            filename_tag_separator=normalize_tag_separator(
                str(data.get("filename_tag_separator", DEFAULT_FILENAME_SEPARATOR))
            ),
            naming_slots=normalize_naming_slots(data.get("naming_slots")),
            custom_tag_groups=normalize_custom_tag_groups(data.get("custom_tag_groups")),
            tag_hotkeys=normalize_tag_hotkeys(data.get("tag_hotkeys")),
            game_tag=str(data.get("game_tag", "")),
            game_tag_parts=game_tag_parts,
            action_labels=action_labels,
            labeling_guide_path=str(data.get("labeling_guide_path", "")),
            labeling_guide_text=str(data.get("labeling_guide_text", "")),
            labeling_notes=str(data.get("labeling_notes", "")),
        )
        return profile

    def to_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["sport"] = SPORT_BASKETBALL
        payload["home"] = self.home.to_dict()
        payload["away"] = self.away.to_dict()
        payload["game_tag_parts"] = [part.to_dict() for part in self.game_tag_parts]
        payload["game_tag"] = self.build_game_tag()
        return payload

    def build_game_tag(self) -> str:
        return build_game_tag_from_parts(self.game_tag_parts)

    def client_label_for_action(self, action_key: str) -> str:
        key = action_key.strip().upper()
        return self.action_labels.get(key, key)

    def template_tokens(self) -> set[str]:
        return set(tokens_from_template(self.naming_template))

    def uses_naming_slot(self, slot_key: str) -> bool:
        return template_uses_slot(self.naming_template, slot_key)

    def button_values_for_slot(self, slot_key: str) -> list[str]:
        """Tag button values: explicit lists first, then roster / action label fallbacks."""
        configured = [
            str(v).strip()
            for v in (self.naming_slots.get(slot_key) or [])
            if str(v).strip()
        ]
        if configured:
            return configured
        if slot_key in ("period", "shot_ranking"):
            return [
                str(v).strip()
                for v in default_naming_slots().get(slot_key, [])
                if str(v).strip()
            ]
        if slot_key == "action":
            return sorted({v for v in self.action_labels.values() if str(v).strip()})
        if slot_key == "player":
            merged: list[str] = []
            for team in (self.home, self.away):
                for pl in team.players:
                    label = " ".join(
                        p
                        for p in (str(pl.number).strip(), str(pl.last_name).strip().upper())
                        if p
                    ).strip()
                    if label:
                        merged.append(label)
            return sorted(set(merged))
        return []

    def sample_for_slot(self, slot_key: str) -> str:
        values = self.naming_slots.get(slot_key) or []
        if values:
            return values[0]
        defaults = {
            "period": "2H",
            "player": "03 WEST",
            "action": self.client_label_for_action("3PTR"),
            "shot_ranking": "1",
        }
        return defaults.get(slot_key, "")

    def preview_filename(self, template: str | None = None) -> str:
        text = normalize_naming_template(
            template if template is not None else self.naming_template
        )
        samples = {
            "[GameTag]": self.build_game_tag() or "2627MBBvsMSU",
            "[Period]": self.sample_for_slot("period"),
            "[Player]": self.sample_for_slot("player"),
            "[Action]": self.sample_for_slot("action"),
            "[ShotRanking]": self.sample_for_slot("shot_ranking"),
        }
        for token, value in samples.items():
            text = text.replace(token, value)
        for group, values in self.custom_tag_groups.items():
            token = custom_tag_token(group)
            sample = values[0] if values else ""
            text = text.replace(token, sample)
        if not text.lower().endswith(".mp4"):
            text += ".mp4"
        return text

    def labeling_context(self) -> str:
        parts: list[str] = []
        if self.labeling_guide_text.strip():
            parts.append(self.labeling_guide_text.strip())
        if self.labeling_notes.strip():
            parts.append("Additional labeling notes:\n" + self.labeling_notes.strip())
        if self.naming_template.strip():
            parts.append("Filename structure template:\n" + self.naming_template.strip())

        tag = self.build_game_tag()
        if tag:
            parts.append(f"Game tag (filename prefix): {tag}")

        for label, team in (("Home", self.home), ("Away", self.away)):
            lines = [
                f"  #{player.number} → {player.last_name}"
                for player in team.players
                if player.number and player.last_name
            ]
            if lines:
                parts.append(
                    f"{label} roster (jersey number maps to last name — numbers may repeat across teams):\n"
                    + "\n".join(lines)
                )

        slot_lines: list[str] = []
        for key in NAMING_SLOT_KEYS:
            values = self.naming_slots.get(key) or []
            if values:
                label = key.replace("_", " ").title()
                slot_lines.append(f"{label}: {', '.join(values)}")
        if slot_lines:
            parts.append(
                "Allowed filename slot values (use these when labeling):\n"
                + "\n".join(f"- {line}" for line in slot_lines)
            )

        action_lines = [
            f"- {key} → client filename label \"{label}\""
            for key, label in sorted(self.action_labels.items())
        ]
        if action_lines:
            parts.append(
                "Basketball action vocabulary (canonical → client label):\n"
                + "\n".join(action_lines)
            )
        return "\n\n".join(parts).strip()


SessionConfig = ClientProfile
