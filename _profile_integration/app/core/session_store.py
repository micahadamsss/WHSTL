from app.core.client_profile import ClientProfile
from app.core.profile_store import load_active_profile, save_profile


def load_session() -> ClientProfile:
    return load_active_profile()


def save_session(config: ClientProfile) -> None:
    save_profile(config)
