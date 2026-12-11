from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from app.core.client_profile import ClientProfile
from app.core.filename_structure import normalize_naming_template
from app.core.roster import normalize_jersey_number

INVALID_FILENAME_CHARS = re.compile(r'[<>:"/\\|?*]')


@dataclass
class ClipAnalysis:
    player: str = "Unknown"
    action: str = "CLIP"
    action_key: str = ""
    number: str = ""
    team: str = "home"
    period: str = ""
    shot_ranking: str = ""


def sanitize_filename(name: str) -> str:
    cleaned = INVALID_FILENAME_CHARS.sub("", name)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned or "clip"


def align_analysis_with_roster(
    session: ClientProfile,
    analysis: ClipAnalysis,
) -> ClipAnalysis:
    """Map jersey number + home/away to the roster last name when possible."""
    if analysis.number:
        analysis.number = normalize_jersey_number(analysis.number)
    roster_name = session.last_name_for(analysis.team, analysis.number)
    if roster_name:
        analysis.player = roster_name
    elif analysis.player:
        analysis.player = analysis.player.strip().upper()
    return analysis


def build_filename(
    session: ClientProfile,
    analysis: ClipAnalysis,
    extension: str,
) -> str:
    analysis = align_analysis_with_roster(session, analysis)
    action_key = (analysis.action_key or analysis.action).strip().upper()
    action_label = session.client_label_for_action(action_key)

    replacements = {
        "[GameTag]": session.build_game_tag() or "GAME",
        "[Period]": analysis.period or session.sample_for_slot("period") or "2H",
        "[Number]": analysis.number or session.sample_for_slot("number") or "",
        "[LastName]": analysis.player or session.sample_for_slot("last_name") or "Unknown",
        "[Action]": action_label or session.sample_for_slot("action") or "CLIP",
        "[ShotRanking]": analysis.shot_ranking or session.sample_for_slot("shot_ranking") or "",
        "[Player]": analysis.player or session.sample_for_slot("last_name") or "Unknown",
    }

    text = normalize_naming_template(session.naming_template)
    for token, value in replacements.items():
        text = text.replace(token, value)

    text = sanitize_filename(text)
    ext = extension if extension.startswith(".") else f".{extension}"
    if not text.lower().endswith(ext.lower()):
        text += ext
    return text


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path

    stem = path.stem
    suffix = path.suffix
    counter = 2
    while True:
        candidate = path.with_name(f"{stem}_{counter}{suffix}")
        if not candidate.exists():
            return candidate
        counter += 1
