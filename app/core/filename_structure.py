from __future__ import annotations

from typing import Any

from app.core.tag_registry import migrate_template_text

NAMING_SLOT_KEYS = (
    "period",
    "player",
    "action",
    "shot_ranking",
    # legacy (read-only fallbacks)
    "number",
    "last_name",
)

SLOT_TO_TOKEN = {
    "period": "[Period]",
    "player": "[Player]",
    "number": "[Number]",
    "last_name": "[LastName]",
    "action": "[Action]",
    "shot_ranking": "[ShotRanking]",
}

DEFAULT_FILENAME_SEPARATOR = "_"


def default_naming_slots() -> dict[str, list[str]]:
    return {
        "period": ["1H", "2H", "OT", "PRE_WARMUP"],
        "player": [],
        "action": [],
        "shot_ranking": ["1", "2", "3", "$$"],
        "number": [],
        "last_name": [],
    }


def normalize_naming_slots(raw: dict[str, Any] | None) -> dict[str, list[str]]:
    base = default_naming_slots()
    if not raw or not isinstance(raw, dict):
        return base
    for key in base:
        values = raw.get(key)
        if not isinstance(values, list):
            continue
        cleaned = [str(v).strip() for v in values if str(v).strip()]
        base[key] = cleaned
    return base


def normalize_naming_template(template: str) -> str:
    return migrate_template_text(template or "")


def normalize_tag_separator(value: str | None) -> str:
    sep = (value or DEFAULT_FILENAME_SEPARATOR).strip()
    if sep in ("_", " ", "-", "."):
        return sep
    return DEFAULT_FILENAME_SEPARATOR