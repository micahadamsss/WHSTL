#!/usr/bin/env python3
"""Launch TAGR (same as run_whstl.py — kept for a clear product name)."""

from pathlib import Path
import runpy

runpy.run_path(str(Path(__file__).resolve().parent / "run_whstl.py"), run_name="__main__")