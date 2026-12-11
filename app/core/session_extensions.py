"""Extra session fields loaded/saved alongside SessionConfig JSON."""

from __future__ import annotations

from typing import Any

from app.core.session import SessionConfig
from app.services.labeling_guide import (
    DEFAULT_NORTHWESTERN_PDF,
    LabelingGuideError,
    extract_pdf_text,
    resolve_guide_path,
)

NORTHWESTERN_NAMING_TEMPLATE = "[GameTag]_[Period]_[Number] [Player]_[Action]"


def apply_labeling_defaults(session: SessionConfig) -> SessionConfig:
    if not getattr(session, "game_tag", ""):
        session.game_tag = ""
    if not getattr(session, "labeling_guide_path", ""):
        session.labeling_guide_path = DEFAULT_NORTHWESTERN_PDF
    if not getattr(session, "labeling_guide_text", ""):
        session.labeling_guide_text = ""
    if session.naming_template == "[Home]_[Player]_[Action]":
        session.naming_template = NORTHWESTERN_NAMING_TEMPLATE
    return session


def hydrate_session(data: dict[str, Any] | None) -> SessionConfig:
    session = SessionConfig.from_dict(data)
    for key in ("game_tag", "labeling_guide_path", "labeling_guide_text"):
        if data and key in data:
            setattr(session, key, str(data[key]))
    return apply_labeling_defaults(session)


def dehydrate_session(session: SessionConfig) -> dict[str, Any]:
    payload = session.to_dict()
    payload["game_tag"] = getattr(session, "game_tag", "")
    payload["labeling_guide_path"] = getattr(session, "labeling_guide_path", "")
    payload["labeling_guide_text"] = getattr(session, "labeling_guide_text", "")
    return payload


def load_guide_text_for_session(session: SessionConfig) -> str:
    cached = getattr(session, "labeling_guide_text", "")
    if cached.strip():
        return cached.strip()

    path = resolve_guide_path(getattr(session, "labeling_guide_path", ""))
    if not path:
        raise LabelingGuideError(
            "No labeling guide PDF found. Browse to your Northwestern PDF in Session Setup."
        )
    text = extract_pdf_text(path)
    session.labeling_guide_text = text
    return text
