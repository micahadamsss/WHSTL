from __future__ import annotations

import re

BASKETBALL_PLAY_ACTIONS: tuple[tuple[str, str], ...] = (
    ("TD", "Play result"),
    ("DUNK", "Play result — dunk"),
    ("LAYUP", "Play result — layup"),
    ("JUMPER", "Play result — jumper"),
    ("FLOATER", "Play result — floater"),
    ("3PTR", "Play result — made three-pointer"),
    ("ASSIST", "Play result — assist"),
    ("STEAL", "Play result — steal"),
    ("BLOCK", "Play result — block"),
    ("RBND", "Play result — rebound"),
)

BASKETBALL_MISC_ACTIONS: tuple[tuple[str, str], ...] = (
    ("SPEECH", "Player or coach speech / rant"),
    ("SOT", "Sound on tape — good sound bite"),
    ("REACT", "Reaction after a big play"),
    ("PASS", "Strong angle of a pass"),
    ("CELEBRATION", "Dancing, cheering"),
    ("EMOTION", "Facial expression — locked in, happy, tired"),
    ("ISO", "Isolated player or coach"),
    ("ISO ACTION", "Locked on one player during the play"),
    ("CLU", "Close-up"),
    ("EST", "Establishing shot"),
    ("SLOW", "Slow motion (120 or 60fps)"),
)

BASKETBALL_PERIOD_TAGS: tuple[str, ...] = (
    "PRE",
    "PRE_ARRIVAL",
    "PRE_SHOUTAROUND",
    "PRE_WARMUP",
    "PRE_ANTHEM",
    "PRE_LR",
    "PRE_LINEUPS",
    "1H",
    "2H",
    "HALF",
    "OT",
    "2OT",
    "3OT",
    "POST",
)


def all_basketball_actions() -> tuple[tuple[str, str, str], ...]:
    rows: list[tuple[str, str, str]] = []
    for key, desc in BASKETBALL_PLAY_ACTIONS:
        rows.append(("Play", key, desc))
    for key, desc in BASKETBALL_MISC_ACTIONS:
        rows.append(("Misc", key, desc))
    return tuple(rows)


def default_action_labels() -> dict[str, str]:
    labels: dict[str, str] = {}
    for _category, key, _desc in all_basketball_actions():
        labels[key] = key
    return labels


def normalize_action_labels(raw: dict[str, str] | None) -> dict[str, str]:
    labels = default_action_labels()
    if not raw:
        return labels
    for key, value in raw.items():
        canonical = key.strip().upper()
        if canonical in labels and value.strip():
            labels[canonical] = value.strip()
    return labels


def merge_action_labels_from_pdf_text(text: str, labels: dict[str, str]) -> dict[str, str]:
    merged = normalize_action_labels(labels)
    upper = text.upper()
    for _category, key, _desc in all_basketball_actions():
        if key in upper:
            merged.setdefault(key, key)
    return merged
