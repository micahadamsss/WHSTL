#!/usr/bin/env python3
"""Apply _labeling_integration/ files into the WHSTL project tree."""

from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STAGING = ROOT / "_labeling_integration"

FILES = (
    "app/core/session.py",
    "app/core/session_store.py",
    "app/core/naming.py",
    "app/services/vision.py",
    "app/ui/pages/session_setup.py",
    "requirements.txt",
)


def main() -> None:
    if not STAGING.is_dir():
        raise SystemExit(f"Missing staging folder: {STAGING}")

    for rel in FILES:
        src = STAGING / rel
        dst = ROOT / rel
        if not src.is_file():
            raise SystemExit(f"Missing staged file: {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        print(f"Updated {rel}")


if __name__ == "__main__":
    main()
