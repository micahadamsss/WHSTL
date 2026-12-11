from __future__ import annotations

import json
from pathlib import Path

from app.core.session_extensions import dehydrate_session, hydrate_session

SESSION_DIR = Path.home() / ".whstl"
SESSION_FILE = SESSION_DIR / "session.json"


def load_session():
    if not SESSION_FILE.exists():
        return hydrate_session(None)

    try:
        data = json.loads(SESSION_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return hydrate_session(None)

    return hydrate_session(data)


def save_session(config) -> None:
    SESSION_DIR.mkdir(parents=True, exist_ok=True)
    SESSION_FILE.write_text(
        json.dumps(dehydrate_session(config), indent=2),
        encoding="utf-8",
    )
