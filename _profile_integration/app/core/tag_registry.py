from __future__ import annotations

import re

from app.core.custom_tags import parse_tag_token

TOKEN_PATTERN = re.compile(
    r"(\[(?:GameTag|Period|Player|Number|LastName|Action|ShotRanking|Tag:[^\]]+)\])"
)

BUILTIN_TAG_LABELS: dict[str, str] = {
    "[GameTag]": "Game Tag",
    "[Period]": "Period",
    "[Player]": "Player",
    "[Number]": "Number",
    "[LastName]": "Last Name",
    "[Action]": "Action",
    "[ShotRanking]": "Shot Ranking",
}

PALETTE_INSERTS: dict[str, list[str]] = {
    "game_tag": ["[GameTag]"],
    "period": ["[Period]"],
    "player": ["[Player]"],
    "action": ["[Action]"],
    "shot_ranking": ["[ShotRanking]"],
}

SLOT_TO_TEMPLATE_TOKEN: dict[str, str] = {
    "period": "[Period]",
    "player": "[Player]",
    "number": "[Number]",
    "last_name": "[LastName]",
    "action": "[Action]",
    "shot_ranking": "[ShotRanking]",
    "game_tag": "[GameTag]",
}

_SEPARATORS = ("_", " ", "-", ".")


def is_structure_token(part: str) -> bool:
    return part.startswith("[") and part.endswith("]")


def is_separator(part: str) -> bool:
    return part in _SEPARATORS or (len(part) == 1 and not part.startswith("["))


def token_label(token: str) -> str:
    if token.strip() == " ":
        return "space"
    custom = parse_tag_token(token)
    if custom:
        return custom
    return BUILTIN_TAG_LABELS.get(token, token.strip("[]"))


def migrate_template_text(template: str) -> str:
    """Collapse legacy number + name into single Player token."""
    text = template or ""
    text = text.replace("[Number] [LastName]", "[Player]")
    text = text.replace("[Number]_[LastName]", "[Player]")
    text = text.replace("[LastName]", "[Player]")
    text = text.replace("[Number]", "[Player]")
    while "__" in text:
        text = text.replace("__", "_")
    return text.strip("_ ")


def tokens_only(parts: list[str]) -> list[str]:
    return [p for p in parts if is_structure_token(p)]


def tokens_from_template(template: str) -> list[str]:
    text = migrate_template_text(template)
    out: list[str] = []
    pos = 0
    while pos < len(text):
        match = TOKEN_PATTERN.match(text, pos)
        if match:
            out.append(match.group(1))
            pos = match.end()
            continue
        ch = text[pos]
        if ch in _SEPARATORS:
            out.append(ch)
        pos += 1
    tokens = tokens_only(out)
    return tokens if tokens else ["[GameTag]"]


def normalize_structure_tokens(
    parts: list[str], separator: str = "_"
) -> list[str]:
    """Tokens only, with one separator between each tag (no leading/trailing)."""
    sep = separator if separator in _SEPARATORS else "_"
    tokens = tokens_only(parts)
    if not tokens:
        return ["[GameTag]"]
    out: list[str] = []
    for i, token in enumerate(tokens):
        if i > 0:
            out.append(sep)
        out.append(token)
    return out


def template_from_parts(parts: list[str], separator: str = "_") -> str:
    normalized = normalize_structure_tokens(parts, separator)
    text: list[str] = []
    for part in normalized:
        if is_separator(part):
            if text:
                text.append(part)
        else:
            text.append(part)
    return "".join(text)


def template_uses_slot(template: str, slot_key: str) -> bool:
    token = SLOT_TO_TEMPLATE_TOKEN.get(slot_key)
    if not token:
        return False
    return token in set(tokens_from_template(template or ""))