from __future__ import annotations

import copy
import re
from typing import Any

from app.core.client_profile import ClientProfile
from app.core.custom_tags import custom_tag_token, misc_pick_key, parse_tag_token
from app.core.filename_structure import normalize_naming_template
from app.core.tag_registry import (
    is_structure_token,
    template_from_parts,
    tokens_from_template,
    tokens_only,
)

_BUILTIN_TOKENS = (
    "GameTag",
    "Period",
    "Number",
    "LastName",
    "Action",
    "ShotRanking",
    "Player",
)
_TOKEN_SPLIT = re.compile(
    r"(\[(?:"
    + "|".join(_BUILTIN_TOKENS)
    + r"|Tag:[^\]]+)\])"
)
_STRAY_TOKEN = re.compile(
    r"\[(?:"
    + "|".join(_BUILTIN_TOKENS)
    + r"|Tag:[^\]]+)\]"
)

EVENT_SLOT_KEYS = ("player", "action")
EVENT_PICK_KEY = "_events"
_LEGACY_EVENT_KEYS = ("number", "last_name")


def _strip_flat_event_fields(data: dict[str, Any]) -> None:
    for k in (*EVENT_SLOT_KEYS, *_LEGACY_EVENT_KEYS):
        data.pop(k, None)


def _empty_event() -> dict[str, str]:
    return {"player": "", "action": ""}


def _normalize_event(event: dict[str, Any]) -> dict[str, str]:
    player = str(event.get("player", "") or "").strip()
    if not player:
        num = str(event.get("number", "") or "").strip()
        name = str(event.get("last_name", "") or "").strip()
        player = " ".join(p for p in (num, name) if p).strip()
    return {
        "player": player,
        "action": str(event.get("action", "") or "").strip(),
    }


def normalize_clip_picks(picks: dict[str, Any] | None) -> dict[str, Any]:
    if not picks:
        return {EVENT_PICK_KEY: []}
    out = dict(picks)
    events_raw = out.get(EVENT_PICK_KEY)
    if isinstance(events_raw, list):
        events = [_normalize_event(e) for e in events_raw]
        if not events and (
            any(str(out.get(k, "")).strip() for k in EVENT_SLOT_KEYS)
            or any(str(out.get(k, "")).strip() for k in _LEGACY_EVENT_KEYS)
        ):
            events = [
                _normalize_event(
                    {
                        "player": out.get("player", ""),
                        "number": out.get("number", ""),
                        "last_name": out.get("last_name", ""),
                        "action": out.get("action", ""),
                    }
                )
            ]
        _strip_flat_event_fields(out)
        out[EVENT_PICK_KEY] = events
        return out
    events: list[dict[str, str]] = []
    if any(
        str(out.get(k, "")).strip()
        for k in (*EVENT_SLOT_KEYS, *_LEGACY_EVENT_KEYS)
    ):
        events.append(
            _normalize_event(
                {
                    "player": out.pop("player", ""),
                    "number": out.pop("number", ""),
                    "last_name": out.pop("last_name", ""),
                    "action": out.pop("action", ""),
                }
            )
        )
    else:
        _strip_flat_event_fields(out)
    out[EVENT_PICK_KEY] = events
    return out


def _event_complete(event: dict[str, str]) -> bool:
    return bool(str(event.get("action", "")).strip())


def _event_has_any_field(event: dict[str, str]) -> bool:
    return any(str(event.get(k, "")).strip() for k in EVENT_SLOT_KEYS)


def clear_slot_from_picks(picks: dict[str, Any], slot_key: str) -> dict[str, Any]:
    """Remove every instance of a tag type from the clip's draft picks."""
    data = normalize_clip_picks(picks)
    if slot_key.startswith("misc:"):
        data.pop(slot_key, None)
        _strip_flat_event_fields(data)
        return data
    if slot_key in ("period", "shot_ranking"):
        data.pop(slot_key, None)
        return data
    events: list[dict[str, str]] = [dict(e) for e in data.get(EVENT_PICK_KEY, [])]
    if slot_key in ("player", "number", "last_name"):
        cleaned: list[dict[str, str]] = []
        for event in events:
            event.pop("player", None)
            event.pop("number", None)
            event.pop("last_name", None)
            if _event_has_any_field(event):
                cleaned.append(event)
        data[EVENT_PICK_KEY] = cleaned
    elif slot_key == "action":
        cleaned = []
        for event in events:
            event.pop("action", None)
            if _event_has_any_field(event):
                cleaned.append(event)
        data[EVENT_PICK_KEY] = cleaned
    _strip_flat_event_fields(data)
    return data


CLEAR_ALL_SLOT = "__CLEAR_ALL__"


def apply_clip_pick(picks: dict[str, Any], slot_key: str, value: str) -> dict[str, Any]:
    """Apply a tag pick; player/action blocks stack instead of overwriting."""
    data = normalize_clip_picks(picks)
    events: list[dict[str, str]] = [dict(e) for e in data.get(EVENT_PICK_KEY, [])]

    if value == CLEAR_ALL_SLOT:
        return clear_slot_from_picks(picks, slot_key)

    if slot_key in ("player", "action", "number", "last_name"):
        if slot_key in _LEGACY_EVENT_KEYS:
            slot_key = "player"
        if value == "":
            if events:
                events[-1].pop(slot_key, None)
                if not _event_has_any_field(events[-1]):
                    events.pop()
        else:
            events = _apply_event_pick(events, slot_key, value)
        data[EVENT_PICK_KEY] = events
        _strip_flat_event_fields(data)
        return data

    if value == "":
        data.pop(slot_key, None)
    else:
        data[slot_key] = value
    _strip_flat_event_fields(data)
    return data


def _apply_event_pick(
    events: list[dict[str, str]], slot_key: str, value: str
) -> list[dict[str, str]]:
    value = value.strip()
    if slot_key == "player":
        if not events or _event_complete(events[-1]):
            events.append(_empty_event())
            events[-1]["player"] = value
        else:
            events[-1]["player"] = value
    elif slot_key == "action":
        if not events:
            events.append(_empty_event())
        elif _event_complete(events[-1]):
            events.append(_empty_event())
        events[-1]["action"] = value
    return events


def _suffix_after_first_event(remainder: list[str]) -> list[str]:
    """Drop extra roster blocks from template; keep shot ranking / misc suffix."""
    i = 0
    while i < len(remainder):
        part = remainder[i]
        if part in ("_", " "):
            i += 1
            continue
        if part in ("[Player]", "[Number]", "[LastName]"):
            while i < len(remainder) and remainder[i] != "[Action]":
                i += 1
            if i < len(remainder) and remainder[i] == "[Action]":
                i += 1
            continue
        break
    return remainder[i:]


def _split_template(template: str) -> tuple[list[str], list[str], list[str]]:
    parts = tokens_from_template(template)
    player_tokens = {"[Player]", "[Number]", "[LastName]"}
    try:
        first_player = next(i for i, p in enumerate(parts) if p in player_tokens)
    except StopIteration:
        return parts, [], []
    try:
        first_act = next(i for i, p in enumerate(parts) if p == "[Action]")
    except StopIteration:
        first_act = first_player
    event_parts = parts[first_player : first_act + 1]
    # Collapse legacy pair to single Player chip for repeating unit
    event_parts = ["[Player]", "[Action]"] if "[Action]" in event_parts else ["[Player]"]
    suffix_parts = _suffix_after_first_event(parts[first_act + 1 :])
    return parts[:first_player], event_parts, suffix_parts


def _singleton_values(profile: ClientProfile, picks: dict[str, Any]) -> dict[str, str]:
    values: dict[str, str] = {
        "[GameTag]": profile.build_game_tag(),
        "[Period]": str(picks.get("period", "")).strip(),
        "[Number]": "",
        "[LastName]": "",
        "[Action]": "",
        "[ShotRanking]": str(picks.get("shot_ranking", "")).strip(),
        "[Player]": "",
    }
    for group in profile.custom_tag_groups:
        token = custom_tag_token(group)
        values[token] = str(picks.get(misc_pick_key(group), "")).strip()
    return values


def _render_token_sequence(
    tokens: list[str], token_values: dict[str, str], separator: str
) -> str:
    chunks: list[str] = []
    for token in tokens:
        if not is_structure_token(token):
            continue
        val = str(token_values.get(token, "")).strip()
        if not val and parse_tag_token(token):
            val = str(token_values.get(token, "")).strip()
        if val:
            chunks.append(val)
    sep = separator if separator in ("_", " ", "-", ".") else "_"
    return sep.join(chunks)


def _render_parts(parts: list[str], token_values: dict[str, str]) -> str:
    out: list[str] = []
    pending_sep = ""
    for part in parts:
        if not part:
            continue
        if part in ("_", " "):
            pending_sep = part
            continue
        if part.startswith("[") and part.endswith("]"):
            val = str(token_values.get(part, "")).strip()
            if not val and parse_tag_token(part):
                val = str(token_values.get(part, "")).strip()
            if not val:
                pending_sep = ""
                continue
            if out:
                out.append(pending_sep)
            out.append(val)
            pending_sep = ""
    return _STRAY_TOKEN.sub("", "".join(out))


def build_draft_filename(
    profile: ClientProfile,
    picks: dict[str, Any],
    extension: str = ".mp4",
) -> str:
    template = normalize_naming_template(profile.naming_template)
    data = normalize_clip_picks(picks)
    singletons = _singleton_values(profile, data)

    prefix_parts, event_parts, suffix_parts = _split_template(template)
    if not event_parts:
        return _finalize_name(
            _render_legacy(template, singletons, data), profile, extension
        )

    sep = profile.filename_tag_separator or "_"
    chunks: list[str] = []
    head = _render_token_sequence(prefix_parts, singletons, sep)
    if head:
        chunks.append(head)

    for event in data.get(EVENT_PICK_KEY, []):
        if not _event_has_any_field(event):
            continue
        ev_vals = dict(singletons)
        ev_vals["[Player]"] = str(event.get("player", "")).strip()
        ev_vals["[Action]"] = str(event.get("action", "")).strip()
        segment = _render_token_sequence(event_parts, ev_vals, sep)
        if segment:
            chunks.append(segment)

    tail = _render_token_sequence(suffix_parts, singletons, sep)
    if tail:
        chunks.append(tail)

    text = sep.join(chunks) if chunks else profile.build_game_tag().strip()
    text = text.replace("__", "_").strip("_ ")
    return _finalize_name(text, profile, extension)


def _render_legacy(
    template: str, singletons: dict[str, str], data: dict[str, Any]
) -> str:
    """Fallback when template has no [Number] token."""
    token_values = dict(singletons)
    events = data.get(EVENT_PICK_KEY, [])
    if events:
        last = events[-1]
        token_values["[Player]"] = str(last.get("player", "")).strip()
        token_values["[Action]"] = str(last.get("action", "")).strip()
    return _render_template_once(template, token_values)


def _render_template_once(template: str, token_values: dict[str, str]) -> str:
    parts = _TOKEN_SPLIT.split(template)
    out: list[str] = []
    pending_sep = ""
    for part in parts:
        if not part:
            continue
        if part.startswith("[") and part.endswith("]"):
            val = str(token_values.get(part, "")).strip()
            if not val:
                pending_sep = ""
                continue
            if out:
                out.append(pending_sep)
            out.append(val)
            pending_sep = ""
        else:
            pending_sep = part
    return _STRAY_TOKEN.sub("", "".join(out)).strip("_ ")


def _finalize_name(text: str, profile: ClientProfile, extension: str) -> str:
    text = text.strip("_ ").strip()
    if not text:
        text = profile.build_game_tag().strip()
    ext = extension if extension.startswith(".") else f".{extension}"
    if ext and text and not text.lower().endswith(ext.lower()):
        text += ext
    return text


def game_tag_only_filename(profile: ClientProfile, extension: str = ".mp4") -> str:
    return build_draft_filename(profile, {}, extension)


def event_count(picks: dict[str, Any]) -> int:
    data = normalize_clip_picks(picks)
    return sum(
        1
        for e in data.get(EVENT_PICK_KEY, [])
        if _event_complete(e) or _event_has_any_field(e)
    )


def copy_clip_picks(picks: dict[str, Any]) -> dict[str, Any]:
    data = normalize_clip_picks(picks)
    return copy.deepcopy(data)