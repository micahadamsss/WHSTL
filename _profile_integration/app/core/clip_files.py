from __future__ import annotations

import subprocess
from pathlib import Path


def delete_clip(path: Path) -> tuple[bool, str]:
    """Move clip to Trash when possible (macOS); otherwise unlink."""
    if not path.is_file():
        return False, "File not found."
    try:
        from send2trash import send2trash

        send2trash(str(path))
        return True, f"Moved to Trash: {path.name}"
    except ImportError:
        pass
    if path.parent.as_posix().startswith("/"):
        posix = str(path.resolve())
        script = f'tell application "Finder" to delete POSIX file "{posix}"'
        try:
            subprocess.run(
                ["osascript", "-e", script],
                check=True,
                capture_output=True,
                timeout=30,
            )
            return True, f"Moved to Trash: {path.name}"
        except (OSError, subprocess.CalledProcessError) as exc:
            return False, f"Trash failed: {exc}"
    try:
        path.unlink()
        return True, f"Deleted: {path.name}"
    except OSError as exc:
        return False, f"Delete failed: {exc}"