from __future__ import annotations

import json
from pathlib import Path

from app.core.app_paths import LEGACY_APP_DATA_DIR, ensure_app_data_dir
from app.core.client_profile import ClientProfile

_DATA = ensure_app_data_dir()
PROFILES_DIR = _DATA / "profiles"
ACTIVE_PROFILE_FILE = _DATA / "active_profile_id.json"
LEGACY_SESSION_FILE = LEGACY_APP_DATA_DIR / "session.json"


def _migrate_legacy_session() -> ClientProfile | None:
    if not LEGACY_SESSION_FILE.exists() or list(PROFILES_DIR.glob("*.json")):
        return None
    try:
        data = json.loads(LEGACY_SESSION_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None

    profile = ClientProfile.from_dict(
        {
            "profile_name": "Imported Session",
            "sport": "Basketball",
            **data,
        }
    )
    save_profile(profile)
    set_active_profile_id(profile.id)
    return profile


def _profile_path(profile_id: str) -> Path:
    return PROFILES_DIR / f"{profile_id}.json"


def list_profiles() -> list[ClientProfile]:
    if not PROFILES_DIR.exists():
        return []
    profiles: list[ClientProfile] = []
    for path in sorted(PROFILES_DIR.glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            profiles.append(ClientProfile.from_dict(data))
        except (json.JSONDecodeError, OSError):
            continue
    profiles.sort(key=lambda p: p.profile_name.lower())
    return profiles


def load_profile(profile_id: str) -> ClientProfile | None:
    path = _profile_path(profile_id)
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    return ClientProfile.from_dict(data)


def save_profile(profile: ClientProfile) -> None:
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)
    _profile_path(profile.id).write_text(
        json.dumps(profile.to_dict(), indent=2),
        encoding="utf-8",
    )


def delete_profile(profile_id: str) -> None:
    path = _profile_path(profile_id)
    if path.is_file():
        path.unlink()
    if get_active_profile_id() == profile_id:
        set_active_profile_id("")


def get_active_profile_id() -> str:
    if not ACTIVE_PROFILE_FILE.is_file():
        return ""
    try:
        data = json.loads(ACTIVE_PROFILE_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return ""
    return str(data.get("active_profile_id", ""))


def set_active_profile_id(profile_id: str) -> None:
    ACTIVE_PROFILE_FILE.parent.mkdir(parents=True, exist_ok=True)
    ACTIVE_PROFILE_FILE.write_text(
        json.dumps({"active_profile_id": profile_id}, indent=2),
        encoding="utf-8",
    )


def load_active_profile() -> ClientProfile:
    migrated = _migrate_legacy_session()
    if migrated is not None:
        return migrated

    active_id = get_active_profile_id()
    if active_id:
        profile = load_profile(active_id)
        if profile is not None:
            return profile

    profiles = list_profiles()
    if profiles:
        set_active_profile_id(profiles[0].id)
        return profiles[0]

    profile = ClientProfile(profile_name="Default Client")
    save_profile(profile)
    set_active_profile_id(profile.id)
    return profile
