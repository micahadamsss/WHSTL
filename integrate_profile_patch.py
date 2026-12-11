#!/usr/bin/env python3
"""Apply profile-based Session Setup integration."""

from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STAGING = ROOT / "_profile_integration"

FILES = (
    "app/core/client_profile.py",
    "app/core/game_tag.py",
    "app/core/session.py",
    "app/core/session_store.py",
    "app/core/naming.py",
    "app/core/pipeline.py",
    "app/services/vision.py",
    "app/services/labeling_guide.py",
    "app/ui/app_window.py",
    "app/ui/sidebar.py",
    "app/ui/pages/process_videos.py",
    "app/ui/pages/home_page.py",
    "app/ui/pages/__init__.py",
    "app/core/custom_tags.py",
    "app/core/client_profile.py",
    "app/core/tagging_draft.py",
    "app/core/settings_store.py",
    "app/core/profile_store.py",
    "app/core/basketball_catalog.py",
    "app/ui/pages/settings.py",
    "app/ui/widgets/action_labels_panel.py",
)

NEW_FILES = (
    "app/core/client_profile.py",
    "app/core/filename_structure.py",
    "app/core/roster.py",
    "app/core/video_scanner.py",
    "app/core/profile_store.py",
    "app/core/basketball_catalog.py",
    "app/services/single_clip.py",
    "app/ui/scroll_bind.py",
    "app/ui/widgets/action_labels_panel.py",
    "app/ui/widgets/filename_structure_panel.py",
    "app/ui/widgets/game_tag_panel.py",
    "app/ui/widgets/team_panel.py",
    "app/ui/widgets/video_player.py",
    "app/ui/widgets/structure_editor_dialog.py",
    "app/ui/widgets/roster_reference_panel.py",
    "app/ui/widgets/tagging_token_panel.py",
    "app/ui/widgets/tagging_setup_dialog.py",
    "app/ui/widgets/filename_structure_builder.py",
    "app/core/tag_registry.py",
    "app/ui/widgets/dashboard_profile_panel.py",
    "app/ui/widgets/slot_values_editor.py",
    "app/core/tagging_draft.py",
)


def main() -> None:
    for rel in NEW_FILES:
        src = ROOT / rel
        if src.is_file():
            print(f"OK {rel}")
        else:
            staged = STAGING / rel
            if staged.is_file():
                staged.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(staged, src)
                print(f"Added {rel}")
            else:
                print(f"WARNING missing {rel}")

    for rel in FILES:
        src = STAGING / rel
        dst = ROOT / rel
        if not src.is_file():
            raise SystemExit(f"Missing staged file: {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        print(f"Updated {rel}")

    for rel in NEW_FILES:
        src = ROOT / rel
        if src.is_file():
            print(f"OK {rel}")
        else:
            print(f"WARNING missing {rel} — copy manually from repo history")


if __name__ == "__main__":
    main()
