from __future__ import annotations

import json
import re
from pathlib import Path

from app.core.naming import ClipAnalysis
from app.core.session import SessionConfig
from app.services.labeling_guide import (
    PERIOD_TAGS,
    allowed_action_tags,
    effective_labeling_guide,
)

GEMINI_MODEL = "gemini-3.6-flash"


class VisionError(RuntimeError):
    pass


def _normalize_tag(value: str) -> str:
    text = value.strip().upper()
    text = re.sub(r"\s+", " ", text)
    return text


def _build_prompt(session: SessionConfig) -> str:
    guide_path = getattr(session, "labeling_guide_path", "")
    guide_text = getattr(session, "labeling_guide_text", "")
    labeling_guide = effective_labeling_guide(guide_path, guide_text)

    game_tag = getattr(session, "game_tag", "") or "Unknown"
    actions = ", ".join(allowed_action_tags())
    periods = ", ".join(PERIOD_TAGS)

    return f"""Analyze these Northwestern basketball video frames and label the clip per the logging guide.

=== Labeling guide ===
{labeling_guide}

=== Session context ===
Game tag (use in filenames): {game_tag}
Home team: {session.home.name or "Unknown"}
Home colors: {session.home.primary_color}, {session.home.secondary_color}
Home roster: {", ".join(session.home.roster) or "Not provided"}
Away team: {session.away.name or "Unknown"}
Away colors: {session.away.primary_color}, {session.away.secondary_color}
Away roster: {", ".join(session.away.roster) or "Not provided"}

Allowed period tags: {periods}
Allowed action tags (pick one): {actions}

Return ONLY valid JSON with this exact shape:
{{
  "player": "LAST NAME or roster match, ALL CAPS",
  "number": "two-digit jersey number when visible, else empty string",
  "action": "one allowed action tag, ALL CAPS",
  "period": "one allowed period tag (e.g. 1H, 2H, PRE_WARMUP)",
  "team": "home or away"
}}

Use roster matches when possible. Player and action must be ALL CAPS. Action must be exactly one allowed tag.
If uncertain on player use "UNKNOWN". If uncertain on action use "CLIP". If uncertain on period use "1H".
"""


def _parse_analysis_response(text: str) -> ClipAnalysis:
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        raise VisionError("Vision model did not return JSON.")

    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError as exc:
        raise VisionError("Vision model returned invalid JSON.") from exc

    team = str(data.get("team", "home")).lower()
    if team not in {"home", "away"}:
        team = "home"

    period = _normalize_tag(str(data.get("period", "1H")))
    period = period.replace(" ", "_")
    if period not in PERIOD_TAGS:
        for tag in PERIOD_TAGS:
            if period.startswith(tag):
                period = tag
                break
        else:
            period = "1H"

    player = _normalize_tag(str(data.get("player", "UNKNOWN")))
    action = _normalize_tag(str(data.get("action", "CLIP")))

    allowed = set(allowed_action_tags())
    if action not in allowed:
        candidates = (
            action,
            action.replace("_", " "),
            action.replace(" ", "_"),
        )
        for candidate in candidates:
            if candidate in allowed:
                action = candidate
                break
        else:
            action = "CLIP"

    return ClipAnalysis(
        player=player,
        action=action,
        number=str(data.get("number", "")).strip(),
        team=team,
        period=period,
    )


def analyze_clip(
    frame_paths: list[Path],
    session: SessionConfig,
    api_key: str,
) -> ClipAnalysis:
    if not api_key:
        raise VisionError("Gemini API key is not configured.")

    if not frame_paths:
        raise VisionError("No frames were extracted for analysis.")

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise VisionError(
            "google-genai is not installed. Run: pip install google-genai"
        ) from exc

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=120_000),
    )

    contents: list[object] = [_build_prompt(session)]
    for frame_path in frame_paths:
        contents.append(
            types.Part.from_bytes(
                data=frame_path.read_bytes(),
                mime_type="image/jpeg",
            )
        )

    try:
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                automatic_function_calling=types.AutomaticFunctionCallingConfig(
                    disable=True,
                ),
            ),
        )
    except Exception as exc:
        raise VisionError(f"Gemini request failed: {exc}") from exc

    response_text = getattr(response, "text", "") or ""
    if not response_text.strip():
        raise VisionError("Vision model returned an empty response.")

    return _parse_analysis_response(response_text)
