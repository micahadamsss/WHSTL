#!/usr/bin/env python3
"""Copy _profile_integration/app into app/ (run if integrate or terminal copy fails)."""

from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "_profile_integration" / "app"
DST = ROOT / "app"


def main() -> None:
    if not SRC.is_dir():
        raise SystemExit(f"Missing staging folder: {SRC}")
    count = 0
    for path in SRC.rglob("*"):
        if path.is_dir():
            continue
        rel = path.relative_to(SRC)
        target = DST / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
        print(f"Copied {rel}")
        count += 1
    print(f"Done — {count} file(s) synced to app/")


if __name__ == "__main__":
    main()
