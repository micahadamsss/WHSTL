from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from app.core.session import SessionConfig

INVALID_FILENAME_CHARS = re.compile(r'[<>:"/\\|?*]')


@dataclass
class ClipAnalysis:
    player: str = "Unknown"
    action: str = "Clip"
    number: str = ""
    team: str = "home"
    period: str = ""


def sanitize_filename(name: str) -> str:
    cleaned = INVALID_FILENAME_CHARS.sub("", name)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned or "clip"


def build_filename(
    session: SessionConfig,
    analysis: ClipAnalysis,
    extension: str,
) -> str:
    home = session.home.name or "Home"
    away = session.away.name or "Away"
    game_tag = getattr(session, "game_tag", "") or "Game"

    replacements = {
        "[GameTag]": game_tag,
        "[Period]": analysis.period or "1H",
        "[Home]": home,
        "[Away]": away,
        "[Player]": analysis.player or "Unknown",
        "[Action]": analysis.action or "Clip",
        "[Number]": analysis.number or "",
    }

    text = session.naming_template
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
