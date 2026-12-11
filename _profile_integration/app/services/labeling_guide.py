from __future__ import annotations

from pathlib import Path

from app.core.basketball_catalog import (
    all_basketball_actions,
    merge_action_labels_from_pdf_text,
)
from app.core.client_profile import ClientProfile

DEFAULT_NORTHWESTERN_PDF = (
    "/Users/micahadams/Documents/zGeneral Assets/Branding/"
    "Northwestern Basketball Video Footage Logging.pdf"
)


class LabelingGuideError(RuntimeError):
    pass


def extract_pdf_text(pdf_path: Path, max_chars: int = 12_000) -> str:
    if not pdf_path.is_file():
        raise LabelingGuideError(f"Labeling guide not found: {pdf_path}")

    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise LabelingGuideError(
            "pypdf is not installed. Run: pip install pypdf"
        ) from exc

    try:
        reader = PdfReader(str(pdf_path))
        parts: list[str] = []
        for page in reader.pages:
            text = page.extract_text() or ""
            if text.strip():
                parts.append(text.strip())
        combined = "\n\n".join(parts).strip()
    except Exception as exc:
        raise LabelingGuideError(f"Could not read PDF: {exc}") from exc

    if not combined:
        raise LabelingGuideError("PDF contained no extractable text.")

    if len(combined) > max_chars:
        combined = combined[:max_chars] + "\n\n[... truncated for API prompt ...]"
    return combined


def effective_labeling_guide(profile: ClientProfile) -> str:
    context = profile.labeling_context()
    if context:
        return context

    path = profile.labeling_guide_path.strip()
    if path:
        return extract_pdf_text(Path(path).expanduser())

    return "Use basketball logging tags and the client's label mappings."


def allowed_action_tags(profile: ClientProfile) -> tuple[str, ...]:
    return tuple(sorted(profile.action_labels.keys()))


def apply_pdf_to_profile(profile: ClientProfile, pdf_path: Path) -> None:
    text = extract_pdf_text(pdf_path)
    profile.labeling_guide_path = str(pdf_path)
    profile.labeling_guide_text = text
    profile.action_labels = merge_action_labels_from_pdf_text(text, profile.action_labels)


def action_prompt_lines(profile: ClientProfile) -> str:
    lines: list[str] = []
    for category, key, description in all_basketball_actions():
        label = profile.client_label_for_action(key)
        lines.append(f"{key} ({category}): {description} → use label \"{label}\"")
    return "\n".join(lines)
