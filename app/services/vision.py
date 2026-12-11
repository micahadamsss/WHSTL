from __future__ import annotations

import json
import re
from pathlib import Path

from app.core.basketball_catalog import all_basketball_actions
from app.core.client_profile import ClientProfile
from app.core.naming import ClipAnalysis
from app.services.labeling_guide import action_prompt_lines, effective_labeling_guide

GEMINI_MODEL = "gemini-3.6-flash"


class VisionError(RuntimeError):
    pass


def _roster_prompt_lines(team) -> str:
    pairs = [
        f"{player.number}→{player.last_name}"
        for player in team.players
        if player.number and player.last_name
    ]
    return ", ".join(pairs)


def _build_prompt(profile: ClientProfile) -> str:
    guide = effective_labeling_guide(profile)
    actions = action_prompt_lines(profile)
    canonical_keys = ", ".join(key for _c, key, _d in all_basketball_actions())

    return f"""Analyze these basketball video frames and label the clip for automated renaming.

CLIENT PROFILE: {profile.profile_name or "Unnamed"}
SPORT: Basketball

LABELING GUIDE:
{guide}

ACTION VOCABULARY (from logging guide — return the canonical action key):
{actions}

Canonical action keys: {canonical_keys}

Teams (same jersey numbers may exist on both teams with different last names — use team + number):
Home: {profile.home.name or "Unknown"} — colors {profile.home.primary_color}, {profile.home.secondary_color}
Home roster (# → last name): {_roster_prompt_lines(profile.home) or "Not provided"}
Away: {profile.away.name or "Unknown"} — colors {profile.away.primary_color}, {profile.away.secondary_color}
Away roster (# → last name): {_roster_prompt_lines(profile.away) or "Not provided"}

Game tag for this session: {profile.build_game_tag() or "GAME"}

Return ONLY valid JSON:
{{
  "player": "LAST NAME or Unknown (must match home/away roster for that number when possible)",
  "number": "jersey number or empty string",
  "action_key": "one canonical key e.g. 3PTR, LAYUP, RBND, ISO ACTION",
  "period": "must match one of the client's period values when possible",
  "shot_ranking": "shot ranking if applicable, else empty string",
  "team": "home or away"
}}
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

    action_key = str(data.get("action_key", data.get("action", "CLIP"))).upper().strip()
    if action_key == "ISO_ACTION":
        action_key = "ISO ACTION"

    return ClipAnalysis(
        player=str(data.get("player", "Unknown")).upper(),
        action_key=action_key,
        action=action_key,
        number=str(data.get("number", "")),
        team=team,
        period=str(data.get("period", "2H")).upper().replace(" ", "_"),
        shot_ranking=str(data.get("shot_ranking", "")).strip(),
    )


def analyze_clip(
    frame_paths: list[Path],
    session: ClientProfile,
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
