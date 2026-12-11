from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Callable
from pathlib import Path

from app.core.app_paths import ensure_app_data_dir

try:
    import cv2
    from PIL import Image
except ImportError:  # pragma: no cover
    cv2 = None  # type: ignore
    Image = None  # type: ignore

_THUMB_DIR = ensure_app_data_dir() / "thumbnails"
_MANIFEST = _THUMB_DIR / "manifest.json"
_LOCK = threading.Lock()
_MANIFEST_DATA: dict[str, str] = {}
_executor: list[threading.Thread] = []


def _ensure_dir() -> None:
    _THUMB_DIR.mkdir(parents=True, exist_ok=True)


def _load_manifest() -> None:
    global _MANIFEST_DATA
    if not _MANIFEST.is_file():
        _MANIFEST_DATA = {}
        return
    try:
        _MANIFEST_DATA = json.loads(_MANIFEST.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        _MANIFEST_DATA = {}


def _save_manifest() -> None:
    _ensure_dir()
    try:
        _MANIFEST.write_text(json.dumps(_MANIFEST_DATA), encoding="utf-8")
    except OSError:
        pass


def _fingerprint(path: Path) -> str:
    try:
        st = path.stat()
        raw = f"{path.resolve()}:{st.st_mtime_ns}:{st.st_size}"
    except OSError:
        raw = str(path.resolve())
    return hashlib.sha256(raw.encode()).hexdigest()[:20]


def thumbnail_path(path: Path) -> Path | None:
    if cv2 is None or Image is None or not path.is_file():
        return None
    _ensure_dir()
    with _LOCK:
        if not _MANIFEST_DATA:
            _load_manifest()
        fp = _fingerprint(path)
        cached = _THUMB_DIR / f"{fp}.jpg"
        if cached.is_file() and _MANIFEST_DATA.get(str(path.resolve())) == fp:
            return cached
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        return None
    try:
        ok, frame = cap.read()
    finally:
        cap.release()
    if not ok or frame is None:
        return None
    try:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(rgb)
        image.thumbnail((200, 120), Image.Resampling.LANCZOS)
        _ensure_dir()
        fp = _fingerprint(path)
        out = _THUMB_DIR / f"{fp}.jpg"
        image.save(out, "JPEG", quality=82)
        with _LOCK:
            _MANIFEST_DATA[str(path.resolve())] = fp
            _save_manifest()
        return out
    except OSError:
        return None


def request_thumbnail(
    path: Path,
    master=None,
    on_ready: Callable[[Path, Path | None], None] | None = None,
    *,
    on_done: Callable[[Path, Path | None], None] | None = None,
) -> None:
    """Generate or load thumbnail on a background thread; never call Tk from the worker."""
    callback = on_done or on_ready
    if callback is None:
        return

    def work() -> None:
        result = thumbnail_path(path)
        callback(path, result)

    threading.Thread(target=work, daemon=True).start()