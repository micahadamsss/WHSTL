from __future__ import annotations

import re
from typing import Any

_TAG_TOKEN_RE = re.compile(r"^\[Tag:(.+)\]$")


def custom_tag_token(group_name: str) -> str:
    name = group_name.strip()
    return f"[Tag:{name}]" if name else ""


def misc_pick_key(group_name: str) -> str:
    return f"misc:{group_name.strip()}"


def parse_misc_pick_key(key: str) -> str | None:
    if key.startswith("misc:"):
        return key[5:].strip() or None
    return None


def normalize_custom_tag_groups(raw: dict[str, Any] | None) -> dict[str, list[str]]:
    if not raw or not isinstance(raw, dict):
        return {}
    out: dict[str, list[str]] = {}
    for name, values in raw.items():
        label = str(name).strip()
        if not label:
            continue
        if not isinstance(values, list):
            continue
        cleaned = [str(v).strip() for v in values if str(v).strip()]
        if cleaned:
            out[label] = cleaned
    return out


def normalize_tag_hotkeys(raw: dict[str, Any] | None) -> dict[str, str]:
    """Map keyboard key name → pick target 'slot:value' (e.g. period:1H)."""
    if not raw or not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, target in raw.items():
        k = str(key).strip().lower()
        t = str(target).strip()
        if k and t and ":" in t:
            out[k] = t
    return out


def parse_tag_token(token: str) -> str | None:
    match = _TAG_TOKEN_RE.match(token)
    return match.group(1).strip() if match else None
