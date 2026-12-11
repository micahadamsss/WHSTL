from __future__ import annotations

import shutil
from pathlib import Path

APP_NAME = "TAGR"

APP_DATA_DIR = Path.home() / ".tagr"
LEGACY_APP_DATA_DIR = Path.home() / ".whstl"

_migrated = False


def ensure_app_data_dir() -> Path:
    """Use ~/.tagr; copy profiles/settings from ~/.whstl once if present."""
    global _migrated
    APP_DATA_DIR.mkdir(parents=True, exist_ok=True)
    if _migrated or not LEGACY_APP_DATA_DIR.exists():
        _migrated = True
        return APP_DATA_DIR

    legacy_profiles = LEGACY_APP_DATA_DIR / "profiles"
    new_profiles = APP_DATA_DIR / "profiles"
    if legacy_profiles.is_dir() and not new_profiles.exists():
        shutil.copytree(legacy_profiles, new_profiles)

    for name in ("settings.json", "active_profile_id.json", "session.json"):
        src = LEGACY_APP_DATA_DIR / name
        dst = APP_DATA_DIR / name
        if src.is_file() and not dst.exists():
            shutil.copy2(src, dst)

    _migrated = True
    return APP_DATA_DIR