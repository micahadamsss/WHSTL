#!/usr/bin/env python3
"""
Run TAGR using the latest staged app code in _profile_integration/.

Staged modules override the same paths under ROOT/app/ without replacing the whole tree.
"""

from __future__ import annotations

import importlib.machinery
import importlib.util
import runpy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STAGING = ROOT / "_profile_integration"
STAGING_APP = STAGING / "app"
ROOT_APP = ROOT / "app"

if not STAGING.is_dir():
    raise SystemExit(f"Missing folder: {STAGING}")


class StagingAppOverlayFinder:
    """Prefer app.* under _profile_integration/app, then fall back to ROOT/app."""

    def find_spec(self, fullname, path, target=None):  # noqa: ANN001
        if fullname != "app" and not fullname.startswith("app."):
            return None

        if fullname == "app":
            portions = [str(p) for p in (STAGING_APP, ROOT_APP) if p.is_dir()]
            if not portions:
                return None
            spec = importlib.machinery.ModuleSpec(fullname, None, is_package=True)
            spec.submodule_search_locations = portions
            spec.origin = portions[0]
            return spec

        rel_parts = fullname.split(".")[1:]
        for base in (STAGING_APP, ROOT_APP):
            module_py = base.joinpath(*rel_parts).with_suffix(".py")
            if module_py.is_file():
                return importlib.util.spec_from_file_location(
                    fullname,
                    module_py,
                    submodule_search_locations=[str(module_py.parent)],
                )
            package_dir = base.joinpath(*rel_parts)
            package_init = package_dir / "__init__.py"
            if package_init.is_file():
                return importlib.util.spec_from_file_location(
                    fullname,
                    package_init,
                    submodule_search_locations=[str(package_dir)],
                )
        return None


def _configure_path() -> tuple[str, str]:
    root_s, staging_s = str(ROOT), str(STAGING)
    for entry in (root_s, staging_s):
        while entry in sys.path:
            sys.path.remove(entry)
    sys.path.insert(0, staging_s)
    sys.path.append(root_s)
    return root_s, staging_s


def _purge_app_modules() -> None:
    for name in list(sys.modules):
        if name == "app" or name.startswith("app."):
            del sys.modules[name]


def _install_overlay_finder() -> None:
    finder = StagingAppOverlayFinder()
    if not any(isinstance(item, StagingAppOverlayFinder) for item in sys.meta_path):
        sys.meta_path.insert(0, finder)


root_s, staging_s = _configure_path()
_install_overlay_finder()
_purge_app_modules()

try:
    import app.ui.pages.process_videos as _tagging_page

    staging_path = STAGING_APP / "ui" / "pages" / "process_videos.py"
    resolved = Path(_tagging_page.__file__).resolve()
    if resolved == staging_path.resolve():
        print("TAGR using staged code (_profile_integration):")
    else:
        print("TAGR WARNING: tagging dashboard not from staging:")
    print(f"  tagging dashboard: {_tagging_page.__file__}")
except Exception as exc:
    print(f"TAGR staging import check failed: {exc}")

main_py = ROOT / "main.py"
if not main_py.is_file():
    raise SystemExit(f"Missing {main_py}")

_configure_path()
_purge_app_modules()

runpy.run_path(str(main_py), run_name="__main__")