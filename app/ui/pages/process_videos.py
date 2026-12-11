from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from tkinter import filedialog
import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.naming import unique_path
from app.core.custom_tags import parse_misc_pick_key
from app.core.game_tag import GameTagPart
from app.core.profile_store import save_profile
from app.core.tagging_draft import (
    CLEAR_ALL_SLOT,
    EVENT_PICK_KEY,
    apply_clip_pick,
    build_draft_filename,
    copy_clip_picks,
    game_tag_only_filename,
    normalize_clip_picks,
)
from app.core.settings_store import AppSettings
from app.core.video_scanner import format_total_size, scan_folder
from app.services.single_clip import RelabelError, relabel_clip_with_ai
from app.ui.widgets.tagging_setup_dialog import open_tagging_setup_dialog
from app.ui.widgets.tagging_token_panel import SLOT_TITLES, TaggingTokenPanel
from app.ui.widgets.video_player import VideoPlayer


class TaggingDashboardPage(ctk.CTkFrame):
    """Preview clips, edit filenames, and manage naming profile in one place."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        get_session: Callable[[], ClientProfile],
        get_settings: Callable[[], AppSettings],
        on_profile_saved: Callable[[ClientProfile], None] | None = None,
        on_go_home: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.get_session = get_session
        self.get_settings = get_settings
        self.on_profile_saved = on_profile_saved
        self.on_go_home = on_go_home
        self.profile = ClientProfile.from_dict(self.get_session().to_dict())
        self._tag_hotkey_bindings: list[str] = []
        self.selected_folder: Path | None = None
        self.video_paths: list[Path] = []
        self._selected_index: int | None = None
        self._selected_indices: set[int] = set()
        self._selection_anchor: int | None = None
        self._clip_picks: dict[str, dict] = {}
        self._busy = False
        self._tag_picks: dict = {EVENT_PICK_KEY: []}

        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(0, weight=1)

        self.gate_frame = ctk.CTkFrame(self, fg_color="transparent")
        self.gate_frame.grid(row=0, column=0, sticky="nsew")
        self.gate_frame.grid_columnconfigure(0, weight=1)
        self.gate_frame.grid_rowconfigure(0, weight=1)

        gate_card = ctk.CTkFrame(self.gate_frame, width=520, corner_radius=12)
        gate_card.grid(row=0, column=0)
        ctk.CTkLabel(
            gate_card,
            text="Tagging Dashboard",
            font=ctk.CTkFont(size=26, weight="bold"),
        ).pack(pady=(40, 8))
        ctk.CTkLabel(
            gate_card,
            text="Choose a folder of clips to start tagging and renaming.",
            font=ctk.CTkFont(size=14),
            text_color=("gray40", "gray60"),
            wraplength=400,
        ).pack(pady=(0, 24))
        ctk.CTkButton(
            gate_card,
            text="Select folder…",
            width=220,
            height=40,
            command=self._prompt_folder,
        ).pack(pady=(0, 12))
        ctk.CTkButton(
            gate_card,
            text="Back to Home",
            width=140,
            fg_color=("gray80", "gray30"),
            command=self._go_home,
        ).pack(pady=(0, 40))

        self.workspace = ctk.CTkFrame(self, fg_color="transparent")
        self.workspace.grid_columnconfigure(1, weight=1)
        self.workspace.grid_columnconfigure(2, weight=0)
        self.workspace.grid_rowconfigure(0, weight=1)

        left = ctk.CTkFrame(self.workspace)
        left.grid(row=0, column=0, sticky="nsew", padx=(24, 12), pady=24)
        left.grid_rowconfigure(2, weight=1)
        left.grid_columnconfigure(0, weight=1)

        folder_row = ctk.CTkFrame(left, fg_color="transparent")
        folder_row.grid(row=0, column=0, sticky="ew", padx=12, pady=(12, 8))
        folder_row.grid_columnconfigure(1, weight=1)
        ctk.CTkLabel(
            folder_row, text="Folder", font=ctk.CTkFont(size=14, weight="bold"), anchor="w"
        ).grid(row=0, column=0, sticky="w", columnspan=2)
        self.folder_label = ctk.CTkLabel(
            folder_row,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
            wraplength=240,
            justify="left",
        )
        self.folder_label.grid(row=1, column=0, sticky="w", pady=(4, 0))
        ctk.CTkButton(
            folder_row, text="Change", width=80, command=self._prompt_folder
        ).grid(row=1, column=1, sticky="e", pady=(4, 0))

        clips_head = ctk.CTkFrame(left, fg_color="transparent")
        clips_head.grid(row=1, column=0, sticky="ew", padx=16, pady=(8, 4))
        ctk.CTkLabel(
            clips_head, text="Clips", font=ctk.CTkFont(size=16, weight="bold"), anchor="w"
        ).pack(anchor="w")
        ctk.CTkLabel(
            clips_head,
            text="⌘/Ctrl+click · Shift+click range",
            font=ctk.CTkFont(size=11),
            text_color=("gray40", "gray60"),
            anchor="w",
        ).pack(anchor="w", pady=(2, 0))

        self.file_list = ctk.CTkScrollableFrame(left, height=280)
        self.file_list.grid(row=2, column=0, sticky="nsew", padx=12, pady=(0, 8))
        self.file_list.grid_columnconfigure(0, weight=1)
        self._file_buttons: list[ctk.CTkButton] = []

        ctk.CTkButton(
            left,
            text="Tagging Setup…",
            height=36,
            font=ctk.CTkFont(size=14, weight="bold"),
            command=self._open_tagging_setup,
        ).grid(row=3, column=0, sticky="ew", padx=12, pady=(0, 12))

        center = ctk.CTkFrame(self.workspace)
        center.grid(row=0, column=1, sticky="nsew", padx=(12, 12), pady=24)
        center.grid_columnconfigure(0, weight=1)
        center.grid_rowconfigure(0, weight=1)

        self.player = VideoPlayer(center)
        self.player.grid(row=0, column=0, sticky="nsew", padx=12, pady=(12, 8))

        rename = ctk.CTkFrame(center)
        rename.grid(row=1, column=0, sticky="ew", padx=12, pady=(0, 8))
        rename.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            rename,
            text="Filename",
            font=ctk.CTkFont(size=16, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, columnspan=3, sticky="w", padx=16, pady=(12, 8))

        ctk.CTkLabel(rename, text="Rename on disk", anchor="w").grid(
            row=1, column=0, sticky="w", padx=16, pady=(0, 8)
        )
        self.filename_entry = ctk.CTkEntry(
            rename, placeholder_text="e.g. 2627MBBvsMSU_2H_03 WEST_3PTR_1.mp4"
        )
        self.filename_entry.grid(row=1, column=1, sticky="ew", padx=(0, 8), pady=(0, 8))
        ctk.CTkButton(
            rename,
            text="Apply rename",
            width=120,
            command=lambda: self._apply_manual_rename(advance=False),
        ).grid(row=1, column=2, padx=(0, 16), pady=(0, 8))

        auto_row = ctk.CTkFrame(rename, fg_color="transparent")
        auto_row.grid(row=2, column=0, columnspan=3, sticky="ew", padx=12, pady=(0, 12))
        ctk.CTkLabel(auto_row, text="Auto rename:", text_color=("gray40", "gray60")).pack(
            side="left", padx=(4, 8)
        )
        ctk.CTkButton(
            auto_row,
            text="AI tag & rename",
            width=140,
            command=self._auto_ai_rename,
        ).pack(side="left", padx=4)
        ctk.CTkButton(
            auto_row,
            text="Profile example",
            width=130,
            fg_color=("gray80", "gray30"),
            hover_color=("gray70", "gray40"),
            text_color=("gray10", "gray90"),
            command=self._auto_profile_example,
        ).pack(side="left", padx=4)
        ctk.CTkButton(
            auto_row,
            text="Fill example only",
            width=120,
            fg_color=("gray80", "gray30"),
            hover_color=("gray70", "gray40"),
            text_color=("gray10", "gray90"),
            command=self._fill_profile_example,
        ).pack(side="left", padx=4)

        self.status_label = ctk.CTkLabel(
            rename,
            text="Edit the name or use an auto button — the file updates on disk when you rename.",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
            wraplength=520,
            justify="left",
        )
        self.status_label.grid(row=3, column=0, columnspan=3, sticky="w", padx=16, pady=(0, 12))

        self.log_box = ctk.CTkTextbox(center, height=88)
        self.log_box.grid(row=2, column=0, sticky="ew", padx=12, pady=(0, 12))
        self.log_box.configure(state="disabled")

        right = ctk.CTkFrame(self.workspace)
        right.grid(row=0, column=2, sticky="nsew", padx=(0, 24), pady=24)
        right.grid_rowconfigure(0, weight=1)
        right.grid_columnconfigure(0, weight=1)

        self.token_panel = TaggingTokenPanel(
            right,
            on_pick=self._on_token_pick,
            on_game_tag_change=self._on_inline_game_tag_change,
        )
        self.token_panel.grid(row=0, column=0, sticky="nsew")

        self._bind_playback_keys()
        self._bind_dashboard_return()
        self._show_gate()
        self.refresh()

    def _bind_playback_keys(self) -> None:
        root = self.winfo_toplevel()
        for sequence in ("<space>", "<Key-l>", "<Key-L>"):
            root.bind(sequence, self._on_playback_key, add="+")

    def _dashboard_active(self) -> bool:
        try:
            if not self.workspace.winfo_ismapped():
                return False
        except Exception:
            return False
        focused = self.focus_get()
        if focused is None:
            return True
        if focused == self:
            return True
        return self._widget_is_descendant(focused, self)

    def _widget_is_descendant(self, widget, ancestor) -> bool:
        current = widget
        while current is not None:
            if current == ancestor:
                return True
            try:
                current = current.master
            except Exception:
                break
        return False

    def _game_tag_entry_widget(self):
        return getattr(self.token_panel, "_game_tag_entry", None)

    def _focus_blocks_dashboard_return(self) -> bool:
        focused = self.focus_get()
        if focused is None:
            return False
        try:
            if focused.winfo_class() == "Text":
                return True
        except Exception:
            pass
        return False

    def _bind_dashboard_return(self) -> None:
        sequences = (
            "<KeyPress-Return>",
            "<KeyPress-KP_Enter>",
            "<KeyPress-Enter>",
        )
        for sequence in sequences:
            self.bind_all(sequence, self._on_dashboard_return, add="+")

    def _on_dashboard_return(self, _event=None) -> str | None:
        if not self._dashboard_active() or not self.winfo_ismapped():
            return None
        if self._focus_blocks_dashboard_return():
            return None
        if not self.video_paths:
            return None

        focused = self.focus_get()
        if focused is not None:
            try:
                if focused.winfo_toplevel() is not self.winfo_toplevel():
                    return None
            except Exception:
                pass
        game_tag = self._game_tag_entry_widget()
        if (
            focused is not None
            and game_tag is not None
            and self._widget_is_descendant(focused, game_tag)
        ):
            if hasattr(self.token_panel, "_emit_game_tag"):
                self.token_panel._emit_game_tag(persist=True)

        self._apply_manual_rename(advance=True)
        if self.video_paths and self._selected_index is not None:
            self.status_label.configure(
                text="Renamed — moved to next clip (Enter to repeat)."
            )
        return "break"

    def _advance_to_next_clip(self, *, from_path: Path | None = None) -> None:
        idx = self._selected_index
        if from_path is not None:
            try:
                resolved = from_path.resolve()
                for i, candidate in enumerate(self.video_paths):
                    if candidate.resolve() == resolved:
                        idx = i
                        break
            except OSError:
                if from_path in self.video_paths:
                    idx = self.video_paths.index(from_path)
        if idx is None:
            return
        next_idx = idx + 1
        if next_idx < len(self.video_paths):
            self._select_index(next_idx, reload_player=True, autoplay=True)

    def _on_playback_key(self, event) -> str | None:
        if not self.winfo_ismapped():
            return None
        widget = self.focus_get()
        if widget is not None and widget is not self.filename_entry:
            try:
                if widget.winfo_class() in ("Entry", "TEntry", "CTkEntry", "Text", "CTkTextbox"):
                    return None
            except Exception:
                pass
        key = getattr(event, "keysym", "")
        if key == "space":
            self.player.toggle_play_pause()
            return "break"
        if key in ("l", "L"):
            self.player.play()
            return "break"
        return None

    def _load_clip(self, path: Path, *, autoplay: bool) -> None:
        self.player.load(path, autoplay=autoplay)

    def begin_session(self) -> None:
        if self.selected_folder and self.video_paths:
            self._show_workspace()
        else:
            self._show_gate()
            self._prompt_folder()

    def on_navigate(self) -> None:
        if self.selected_folder and self.video_paths:
            self._show_workspace()
        else:
            self._show_gate()

    def _show_gate(self) -> None:
        self.workspace.grid_remove()
        self.gate_frame.grid(row=0, column=0, sticky="nsew")

    def _show_workspace(self) -> None:
        self.gate_frame.grid_remove()
        self.workspace.grid(row=0, column=0, sticky="nsew")

    def _go_home(self) -> None:
        if self.on_go_home:
            self.on_go_home()

    def _prompt_folder(self) -> None:
        folder = filedialog.askdirectory(title="Choose a folder of clips")
        if not folder:
            return
        self._set_folder(Path(folder))

    def _set_folder(self, folder: Path) -> None:
        self.selected_folder = folder
        scanned = scan_folder(self.selected_folder)
        self.video_paths = [v.path for v in scanned]
        self._clip_picks.clear()
        self._update_folder_label(scanned)
        self._rebuild_file_list()
        if self.video_paths:
            self._select_index(0)
        self._show_workspace()

    def _update_folder_label(self, scanned=None) -> None:
        if not self.selected_folder:
            self.folder_label.configure(text="No folder loaded")
            return
        if scanned is None:
            scanned = scan_folder(self.selected_folder)
        self.folder_label.configure(
            text=f"{self.selected_folder.name}\n{len(self.video_paths)} clip(s) · {format_total_size(scanned)}"
        )

    def refresh(self) -> None:
        profile = self.get_profile_snapshot()
        self.token_panel.load_profile(profile)
        self._rebind_tag_hotkeys(profile)

    def get_profile_snapshot(self) -> ClientProfile:
        return ClientProfile.from_dict(self.profile.to_dict())

    def _active_profile(self) -> ClientProfile:
        return self.get_profile_snapshot()

    def _open_tagging_setup(self) -> None:
        def _on_saved(profile: ClientProfile) -> None:
            self.profile = ClientProfile.from_dict(profile.to_dict())
            if self.on_profile_saved:
                self.on_profile_saved(self.profile)
            self.refresh()
            self.status_label.configure(text="Tagging setup saved.")
            self._log("Tagging setup saved.")

        def _on_live(draft: ClientProfile) -> None:
            self.token_panel.load_profile(draft)

        open_tagging_setup_dialog(
            self,
            self.profile,
            on_saved=_on_saved,
            on_live_change=_on_live,
        )

    def _slot_label(self, slot_key: str) -> str:
        if slot_key.startswith("misc:"):
            return parse_misc_pick_key(slot_key) or slot_key
        return SLOT_TITLES.get(slot_key, slot_key)

    def _rebind_tag_hotkeys(self, profile: ClientProfile) -> None:
        root = self.winfo_toplevel()
        for seq in self._tag_hotkey_bindings:
            try:
                root.unbind(seq)
            except Exception:
                pass
        self._tag_hotkey_bindings.clear()
        for key, target in profile.tag_hotkeys.items():
            sequence = f"<Key-{key}>" if len(key) == 1 else f"<{key}>"
            root.bind(
                sequence,
                lambda e, t=target: self._on_tag_hotkey(e, t),
                add="+",
            )
            self._tag_hotkey_bindings.append(sequence)

    def _on_tag_hotkey(self, event, target: str) -> str:
        if not self.winfo_ismapped():
            return ""
        try:
            if not self.workspace.winfo_ismapped():
                return ""
        except Exception:
            return ""
        widget = self.focus_get()
        if widget is not None:
            try:
                if widget.winfo_class() in ("Entry", "TEntry", "CTkEntry", "Text", "CTkTextbox"):
                    return ""
            except Exception:
                pass
        self._apply_hotkey_target(target)
        return "break"

    def _apply_hotkey_target(self, target: str) -> None:
        if target.startswith("misc:"):
            _, group, value = target.split(":", 2)
            self._on_token_pick(f"misc:{group}", value)
            return
        if ":" not in target:
            return
        slot_key, value = target.split(":", 1)
        self._on_token_pick(slot_key, value)

    def _clear_filename_draft(self) -> None:
        self._tag_picks = {EVENT_PICK_KEY: []}
        self._show_filename_preview()

    def _show_filename_preview(self) -> None:
        path = self._current_path()
        ext = path.suffix if path else ".mp4"
        profile = self._active_profile()
        name = build_draft_filename(profile, self._tag_picks, ext)
        self.filename_entry.delete(0, "end")
        self.filename_entry.insert(0, name)

    def _game_tag_preview(self) -> None:
        path = self._current_path()
        ext = path.suffix if path else ".mp4"
        profile = self._active_profile()
        name = game_tag_only_filename(profile, ext)
        self.filename_entry.delete(0, "end")
        self.filename_entry.insert(0, name)

    def _paths_for_selection(self) -> list[Path]:
        if not self._selected_indices:
            one = self._current_path()
            return [one] if one else []
        return [
            self.video_paths[i]
            for i in sorted(self._selected_indices)
            if 0 <= i < len(self.video_paths)
        ]

    def _picks_key(self, path: Path) -> str:
        return str(path.resolve())

    def _picks_for_path(self, path: Path) -> dict:
        raw = self._clip_picks.get(self._picks_key(path), {})
        return normalize_clip_picks(raw)

    def _save_picks_for_path(self, path: Path, picks: dict) -> None:
        key = self._picks_key(path)
        data = copy_clip_picks(picks)
        if data.get(EVENT_PICK_KEY) or any(
            k != EVENT_PICK_KEY and str(v).strip() for k, v in data.items()
        ):
            self._clip_picks[key] = data
        else:
            self._clip_picks.pop(key, None)

    def _migrate_clip_picks(self, old_path: Path, new_path: Path) -> None:
        old_key = self._picks_key(old_path)
        new_key = self._picks_key(new_path)
        if old_key in self._clip_picks:
            self._clip_picks[new_key] = self._clip_picks.pop(old_key)

    def _on_inline_game_tag_change(self, value: str, persist: bool) -> None:
        profile = self._active_profile()
        if value:
            profile.game_tag_parts = [GameTagPart(label="Game tag", value=value)]
        else:
            profile.game_tag_parts = [GameTagPart(label="Game tag", value="")]
        self.profile = profile
        root = self.winfo_toplevel()
        if hasattr(root, "profile"):
            root.profile = profile
        self._show_filename_preview()
        if persist:
            save_profile(profile)
            if self.on_profile_saved:
                self.on_profile_saved(profile, reload_tags=False)
            self.status_label.configure(text="Game tag saved.")
        else:
            self.status_label.configure(text="Game tag updated — Apply rename when ready.")

    def _on_token_pick(self, slot_key: str, value: str) -> None:
        if slot_key == "__clear__":
            targets = self._paths_for_selection()
            for path in targets:
                self._save_picks_for_path(path, {EVENT_PICK_KEY: []})
            if len(targets) == 1:
                self._tag_picks = {EVENT_PICK_KEY: []}
                self._game_tag_preview()
                self.status_label.configure(
                    text="Tags cleared — filename shows game tag only."
                )
            elif len(targets) > 1:
                self._tag_picks = {EVENT_PICK_KEY: []}
                self._game_tag_preview()
                empty = {self._picks_key(p): {EVENT_PICK_KEY: []} for p in targets}
                self._rename_paths(targets, per_path_picks=empty)
                self.status_label.configure(
                    text=f"Cleared tags and renamed {len(targets)} clips to game tag only."
                )
            else:
                self._tag_picks = {EVENT_PICK_KEY: []}
                self._game_tag_preview()
            return

        targets = self._paths_for_selection()
        if len(targets) > 1:
            per_path: dict[str, dict] = {}
            for path in targets:
                picks = apply_clip_pick(self._picks_for_path(path), slot_key, value)
                self._save_picks_for_path(path, picks)
                per_path[self._picks_key(path)] = picks
            self._tag_picks = apply_clip_pick(self._tag_picks, slot_key, value)
            self._refresh_filename_from_picks()
            if value in ("", CLEAR_ALL_SLOT):
                self._rename_paths(targets, per_path_picks=per_path)
                self.status_label.configure(
                    text=f"Cleared {self._slot_label(slot_key)} on {len(targets)} clips."
                )
            else:
                self._rename_paths(targets, per_path_picks=per_path)
                self.status_label.configure(
                    text=f"Updated {self._slot_label(slot_key)} on {len(targets)} clips."
                )
            return

        self._tag_picks = apply_clip_pick(self._tag_picks, slot_key, value)
        if len(targets) == 1:
            self._save_picks_for_path(targets[0], self._tag_picks)
        self._refresh_filename_from_picks()
        n_events = len(self._tag_picks.get(EVENT_PICK_KEY, []))
        if value in ("", CLEAR_ALL_SLOT):
            self.status_label.configure(
                text=f"Cleared all {self._slot_label(slot_key)} tags — Apply rename when ready."
            )
        elif slot_key == "action":
            self.status_label.configure(
                text=f"Block {n_events} saved — pick another Player, then Action."
            )
        elif slot_key == "player" and n_events > 1:
            self.status_label.configure(
                text=f"Player block {n_events} — pick Action."
            )
        else:
            self.status_label.configure(
                text="Filename updated — Apply rename when ready."
            )

    def _refresh_filename_from_picks(self) -> None:
        self._show_filename_preview()

    def _rename_paths(
        self,
        paths: list[Path],
        *,
        per_path_picks: dict[str, dict[str, str]] | None = None,
    ) -> None:
        profile = self._active_profile()
        for path in paths:
            key = self._picks_key(path)
            if per_path_picks is not None:
                picks = dict(per_path_picks.get(key, {}))
            else:
                picks = self._picks_for_path(path)
            new_name = build_draft_filename(profile, picks, path.suffix or ".mp4")
            if not new_name:
                continue
            self._rename_path_quiet(path, new_name)

    def _fill_profile_example(self) -> None:
        profile = self._active_profile()
        name = profile.preview_filename()
        path = self._current_path()
        if path and not name.lower().endswith(path.suffix.lower()):
            if path.suffix and not name.endswith(path.suffix):
                pass
        self.filename_entry.delete(0, "end")
        self.filename_entry.insert(0, name)
        self.status_label.configure(text="Filled filename from profile example (not renamed yet).")

    def _auto_profile_example(self) -> None:
        self._fill_profile_example()
        self._apply_manual_rename()

    def _auto_ai_rename(self) -> None:
        self._relabel_current()

    def _apply_manual_rename(self, *, advance: bool = False) -> None:
        if advance:
            path = self._current_path()
            paths = [path] if path else self._paths_for_selection()
        else:
            paths = self._paths_for_selection()
        if not paths:
            self._log("Select a clip first.")
            return
        new_name = self.filename_entry.get().strip()
        if not new_name:
            self._log("Enter a filename.")
            return
        if Path(new_name).name != new_name or "/" in new_name or "\\" in new_name:
            self._log("Filename must not include paths.")
            return

        if len(paths) == 1:
            path = paths[0]
            if not Path(new_name).suffix and path.suffix:
                new_name = f"{new_name}{path.suffix}"
            self._rename_path_quiet(
                path, new_name, log_message=f"Renamed to {new_name}", advance=advance
            )
            if advance:
                self._advance_to_next_clip(from_path=path)
            return

        profile = self._active_profile()
        for path in paths:
            picks = self._picks_for_path(path)
            built = build_draft_filename(profile, picks, path.suffix or ".mp4")
            name = built if built else new_name
            self._rename_path_quiet(path, name)
        self.status_label.configure(text=f"Renamed {len(paths)} clips from current tags.")

    def _rename_path_quiet(
        self,
        path: Path,
        new_name: str,
        log_message: str | None = None,
        *,
        advance: bool = False,
    ) -> None:
        if Path(new_name).name != new_name or "/" in new_name or "\\" in new_name:
            self._log(f"Skip {path.name}: invalid filename.")
            return
        if not Path(new_name).suffix and path.suffix:
            new_name = f"{new_name}{path.suffix}"

        target = unique_path(path.parent / new_name)
        if target.resolve() == path.resolve():
            return
        try:
            path.rename(target)
        except OSError as exc:
            self._log(f"Rename failed for {path.name}: {exc}")
            return

        self._migrate_clip_picks(path, target)
        if path in self.video_paths:
            idx = self.video_paths.index(path)
            self.video_paths[idx] = target
        msg = log_message or f"Renamed {path.name} → {target.name}"
        self._log(msg)
        self._rebuild_file_list()
        if (
            not advance
            and self._selected_index is not None
            and 0 <= self._selected_index < len(self.video_paths)
        ):
            self._update_clip_highlighting()
            self._load_clip(self.video_paths[self._selected_index], autoplay=False)

    def _on_path_renamed(self, old_path: Path, new_path: Path, message: str) -> None:
        self._log(message)
        self.status_label.configure(text=message)
        self._migrate_clip_picks(old_path, new_path)
        if old_path in self.video_paths:
            idx = self.video_paths.index(old_path)
            self.video_paths[idx] = new_path
            self._rebuild_file_list()
            self._select_index(idx, reload_player=False)
        self._tag_picks = self._picks_for_path(new_path)
        self._load_clip(new_path, autoplay=False)
        self.refresh()

    def _rebuild_file_list(self) -> None:
        for button in self._file_buttons:
            button.destroy()
        self._file_buttons.clear()

        for index, path in enumerate(self.video_paths):
            btn = ctk.CTkButton(
                self.file_list,
                text=path.name,
                anchor="w",
                height=32,
                fg_color="transparent",
                hover_color=("gray85", "gray28"),
                text_color=("gray10", "gray90"),
            )
            btn.bind(
                "<Button-1>",
                lambda e, i=index: self._on_clip_pressed(i, e),
                add="+",
            )
            btn.grid(row=index, column=0, sticky="ew", pady=2)
            self._file_buttons.append(btn)
        self._update_clip_highlighting()

    def _modifier_multiselect(self, event) -> bool:
        state = getattr(event, "state", 0)
        return bool(state & 0x0004) or bool(state & 0x0008) or bool(state & 0x0010)

    def _modifier_shift(self, event) -> bool:
        return bool(getattr(event, "state", 0) & 0x0001)

    def _on_clip_pressed(self, index: int, event) -> None:
        if index < 0 or index >= len(self.video_paths):
            return
        if self._modifier_shift(event) and self._selection_anchor is not None:
            low = min(self._selection_anchor, index)
            high = max(self._selection_anchor, index)
            self._selected_indices = set(range(low, high + 1))
        elif self._modifier_multiselect(event):
            if index in self._selected_indices:
                self._selected_indices.discard(index)
            else:
                self._selected_indices.add(index)
            self._selection_anchor = index
        else:
            self._selected_indices = {index}
            self._selection_anchor = index
        self._selected_index = index
        self._update_clip_highlighting()
        path = self.video_paths[index]
        previous = self.player.current_path
        new_clip = previous is None or path.resolve() != previous.resolve()
        self._load_clip(path, autoplay=new_clip)
        self._tag_picks = self._picks_for_path(path)
        self._show_filename_preview()
        n = len(self._selected_indices)
        if n > 1:
            self.status_label.configure(
                text=f"{n} clips selected — tag buttons rename all selected."
            )
        else:
            self.status_label.configure(
                text=f"Selected: {path.name} — game tag + picks shown in filename."
            )

    def _update_clip_highlighting(self) -> None:
        for i, btn in enumerate(self._file_buttons):
            if i in self._selected_indices:
                btn.configure(fg_color=("gray75", "gray30"))
            else:
                btn.configure(fg_color="transparent")

    def _select_index(
        self, index: int, reload_player: bool = True, *, autoplay: bool = False
    ) -> None:
        if index < 0 or index >= len(self.video_paths):
            return
        self._selected_indices = {index}
        self._selection_anchor = index
        self._selected_index = index
        self._update_clip_highlighting()
        path = self.video_paths[index]
        if reload_player:
            self._load_clip(path, autoplay=autoplay)
        self._tag_picks = self._picks_for_path(path)
        self._show_filename_preview()
        self.status_label.configure(
            text=f"Selected: {path.name} — game tag + picks shown in filename."
        )

    def _current_path(self) -> Path | None:
        if self._selected_index is None or self._selected_index >= len(self.video_paths):
            if self.player.current_path:
                return self.player.current_path
            return None
        return self.video_paths[self._selected_index]

    def _set_busy(self, busy: bool) -> None:
        self._busy = busy

    def _log(self, message: str) -> None:
        self.log_box.configure(state="normal")
        self.log_box.insert("end", message + "\n")
        self.log_box.see("end")
        self.log_box.configure(state="disabled")
        self.update_idletasks()

    def _relabel_current(self) -> None:
        path = self._current_path()
        if not path:
            self._log("Select or open a clip first.")
            return
        if self._busy:
            return

        self._set_busy(True)
        self._log(f"AI tagging: {path.name}")

        def _work() -> None:
            try:
                profile = self._active_profile()
                new_path, analysis, new_name = relabel_clip_with_ai(
                    path, profile, self.get_settings()
                )
                msg = (
                    f"AI renamed to {new_name} · {analysis.player} "
                    f"#{analysis.number} ({analysis.team})"
                )
                self.after(0, lambda: self._on_clip_relabeled(path, new_path, new_name, msg))
            except RelabelError as exc:
                self.after(0, lambda: self._on_clip_error(str(exc)))

        import threading

        threading.Thread(target=_work, daemon=True).start()

    def _on_clip_relabeled(
        self, old_path: Path, new_path: Path, new_name: str, message: str
    ) -> None:
        self._set_busy(False)
        self._log(message)
        self.filename_entry.delete(0, "end")
        self.filename_entry.insert(0, new_name)
        self._on_path_renamed(old_path, new_path, message)

    def _on_clip_error(self, message: str) -> None:
        self._set_busy(False)
        self._log(f"Error: {message}")
        self.status_label.configure(text=message)


# Backwards-compatible import name
ProcessVideosPage = TaggingDashboardPage
