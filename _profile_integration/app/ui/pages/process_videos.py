from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
import queue
import threading
import tkinter as tk
from tkinter import filedialog

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.clip_files import delete_clip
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
from app.core.video_scanner import format_total_size, folder_total_bytes, scan_folder
from app.ui.scroll_bind import refresh_trackpad_scroll
from app.ui.widgets.clip_info_panel import ClipInfoPanel
from app.ui.widgets.clip_list_panel import ClipListPanel
from app.ui.widgets.clip_tag_bubbles import ClipTagBubblesStrip
from app.ui.widgets.glass_card import GlassCard
from app.ui.widgets.tagging_setup_dialog import open_tagging_setup_dialog
from app.ui.widgets.tagging_token_panel import SLOT_TITLES, TaggingTokenPanel
from app.ui.widgets.video_player import VideoPlayer
from app.ui.theme_tokens import (
    AMBIENT_BASE,
    GLASS_BORDER,
    GLASS_FILL,
    MIST_MUTED,
    RADIUS_CARD,
    ctk_pair,
    glass_panel_kwargs,
    shell_frame_kwargs,
)


class TaggingDashboardPage:
    """Dashboard widgets on the app window (no full-bleed page frame)."""

    COL_LEFT = 1
    COL_CENTER = 2
    COL_RIGHT = 3

    def __init__(
        self,
        host: ctk.CTk,
        get_session: Callable[[], ClientProfile],
        get_settings: Callable[[], AppSettings],
        on_profile_saved: Callable[[ClientProfile], None] | None = None,
        on_go_home: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        del kwargs
        self._host = host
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
        self._tag_picks: dict = {EVENT_PICK_KEY: []}
        self._bg_queue: queue.SimpleQueue = queue.SimpleQueue()

        host.grid_columnconfigure(self.COL_LEFT, weight=0, minsize=300)
        host.grid_columnconfigure(self.COL_CENTER, weight=1)
        host.grid_columnconfigure(self.COL_RIGHT, weight=0)
        host.grid_rowconfigure(1, weight=8)
        host.grid_rowconfigure(3, weight=2)

        self.gate_frame = ctk.CTkFrame(self._host, **shell_frame_kwargs())
        self.gate_frame.grid_remove()
        self.gate_frame.grid_columnconfigure(0, weight=1)
        self.gate_frame.grid_rowconfigure(0, weight=1)

        gate_card = ctk.CTkFrame(self.gate_frame, width=520, **glass_panel_kwargs())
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
            text_color=ctk_pair(MIST_MUTED),
            wraplength=400,
        ).pack(pady=(0, 24))
        ctk.CTkButton(
            gate_card,
            text="Select folder…",
            width=220,
            height=40,
            command=self._prompt_folder,
        ).pack(pady=(0, 12))
        _header_fill = ctk_pair(GLASS_FILL)
        self.dashboard_header = ctk.CTkFrame(
            self._host,
            height=48,
            fg_color=_header_fill,
            bg_color=ctk_pair(AMBIENT_BASE),
            border_color=ctk_pair(GLASS_BORDER),
            border_width=1,
            corner_radius=RADIUS_CARD,
        )
        self.dashboard_header.grid_remove()

        clips_card = GlassCard(self._host, radius=RADIUS_CARD)
        clips_card.surface.grid_rowconfigure(0, weight=1)
        clips_card.surface.grid_columnconfigure(0, weight=1)

        folder_row = ctk.CTkFrame(self._host, fg_color="transparent")
        folder_row.grid(
            row=0, column=self.COL_LEFT, sticky="ew", padx=12, pady=(6, 4)
        )
        folder_row.grid_columnconfigure(1, weight=1)
        ctk.CTkLabel(
            folder_row,
            text="Footage Select",
            font=ctk.CTkFont(size=14, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", columnspan=2)
        self.folder_label = ctk.CTkLabel(
            folder_row,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
            wraplength=268,
            justify="left",
        )
        self.folder_label.grid(row=1, column=0, sticky="w", pady=(4, 0))
        ctk.CTkButton(
            folder_row, text="Change", width=80, command=self._prompt_folder
        ).grid(row=1, column=1, sticky="e", pady=(4, 0))

        setup_panel = GlassCard(self._host, radius=RADIUS_CARD)
        setup_panel.grid(
            row=1, column=self.COL_LEFT, sticky="ew", padx=12, pady=(4, 6)
        )
        setup_panel.surface.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            setup_panel.surface,
            text="Tagging Setup",
            font=ctk.CTkFont(size=16, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, columnspan=2, sticky="w", padx=14, pady=(12, 4))
        self.setup_profile_label = ctk.CTkLabel(
            setup_panel.surface,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
            wraplength=268,
            justify="left",
        )
        self.setup_profile_label.grid(row=1, column=0, columnspan=2, sticky="ew", padx=14, pady=(0, 8))
        ctk.CTkButton(
            setup_panel.surface,
            text="Edit setup…",
            height=34,
            font=ctk.CTkFont(size=13, weight="bold"),
            command=self._open_tagging_setup,
        ).grid(row=2, column=0, columnspan=2, sticky="ew", padx=14, pady=(0, 12))

        clips_head = ctk.CTkFrame(self._host, fg_color="transparent")
        clips_head.grid(
            row=2, column=self.COL_LEFT, sticky="ew", padx=16, pady=(2, 2)
        )
        ctk.CTkLabel(
            clips_head,
            text="Clip bin",
            font=ctk.CTkFont(size=16, weight="bold"),
            anchor="w",
        ).pack(anchor="w")

        clips_card.grid(
            row=3, column=self.COL_LEFT, sticky="nsew", padx=12, pady=(0, 8)
        )

        self.clip_list = ClipListPanel(
            clips_card.surface,
            on_press=self._on_clip_pressed,
            ui_queue=self._bg_queue,
        )
        self.clip_list.grid(row=0, column=0, sticky="nsew", padx=4, pady=4)

        tags_header = ctk.CTkFrame(self._host, fg_color="transparent")
        tags_header.grid(
            row=0, column=self.COL_CENTER, sticky="ew", padx=4, pady=(0, 4)
        )
        tags_header.grid_columnconfigure(0, weight=1)
        self.clip_tag_bubbles = ClipTagBubblesStrip(tags_header)
        self.clip_tag_bubbles.grid(row=0, column=0, sticky="ew")

        self.player_shell = GlassCard(self._host, radius=RADIUS_CARD)
        self.player_shell.grid(
            row=1, column=self.COL_CENTER, sticky="nsew", padx=4, pady=(0, 6)
        )
        self.player_shell.surface.grid_columnconfigure(0, weight=1)
        self.player_shell.surface.grid_rowconfigure(0, weight=1)
        self.player = VideoPlayer(self.player_shell.surface, fg_color="transparent")
        self.player.grid(row=0, column=0, sticky="nsew", padx=4, pady=4)

        rename = GlassCard(self._host, radius=RADIUS_CARD)
        rename.grid(
            row=2, column=self.COL_CENTER, sticky="ew", padx=4, pady=(0, 6)
        )
        rename.surface.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            rename.surface,
            text="Filename on disk",
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, columnspan=4, sticky="w", padx=12, pady=(8, 4))

        self.filename_entry = ctk.CTkEntry(
            rename.surface,
            placeholder_text="e.g. 2627MBBvsMSU_2H_03 WEST_3PTR_1.mp4",
            height=36,
        )
        self.filename_entry.grid(
            row=1, column=0, columnspan=4, sticky="ew", padx=12, pady=(0, 4)
        )
        btn_row = ctk.CTkFrame(rename.surface, fg_color="transparent")
        btn_row.grid(row=2, column=0, columnspan=4, sticky="w", padx=12, pady=(0, 4))
        ctk.CTkButton(
            btn_row,
            text="Apply rename",
            width=120,
            command=lambda: self._apply_manual_rename(advance=False),
        ).pack(side="left", padx=(0, 8))
        ctk.CTkButton(
            btn_row,
            text="Reset",
            width=88,
            fg_color=("gray80", "gray30"),
            hover_color=("gray70", "gray40"),
            text_color=("gray10", "gray90"),
            command=self._reset_clip_label,
        ).pack(side="left", padx=(0, 8))
        ctk.CTkButton(
            btn_row,
            text="Delete clip",
            width=100,
            fg_color=("gray80", "gray30"),
            hover_color=("gray70", "gray40"),
            text_color=("gray10", "gray90"),
            command=self._delete_selected_clips,
        ).pack(side="left")

        self.status_label = ctk.CTkLabel(
            rename.surface,
            text="Return applies rename & next clip · Delete resets tags · ⌥ Delete moves clip to Trash",
            font=ctk.CTkFont(size=11),
            text_color=ctk_pair(MIST_MUTED),
            anchor="w",
            wraplength=640,
            justify="left",
        )
        self.status_label.grid(row=3, column=0, columnspan=4, sticky="w", padx=12, pady=(0, 6))

        tags_shell = GlassCard(self._host, radius=RADIUS_CARD)
        tags_shell.grid(
            row=3, column=self.COL_CENTER, sticky="nsew", padx=4, pady=(0, 2)
        )
        tags_shell.surface.grid_rowconfigure(0, weight=1)
        tags_shell.surface.grid_columnconfigure(0, weight=1)

        self.token_panel = TaggingTokenPanel(
            tags_shell.surface,
            on_pick=self._on_token_pick,
            on_game_tag_change=self._on_inline_game_tag_change,
        )
        self.token_panel.grid(row=0, column=0, sticky="nsew", padx=6, pady=6)

        self.clip_info_panel = ClipInfoPanel(self._host)
        self.clip_info_panel.grid(
            row=0,
            column=self.COL_RIGHT,
            rowspan=4,
            sticky="nsew",
            padx=(8, 12),
            pady=(6, 8),
        )

        self._dashboard_parts = (
            self.dashboard_header,
            folder_row,
            setup_panel,
            clips_head,
            clips_card,
            tags_header,
            self.player_shell,
            rename,
            tags_shell,
            self.clip_info_panel,
        )

        refresh_trackpad_scroll(self.clip_list)

        self._bind_playback_keys()
        self._bind_reset_hotkeys()
        self._bind_delete_hotkeys()
        self._bind_dashboard_return()
        self._show_workspace()
        self.refresh()
        self.after(100, self._process_bg_queue)
        self.after(250, lambda: self.player._on_player_resize())

    def tkraise(self, *_args, **_kwargs) -> None:
        """No-op: widgets live on the app window, not a stacked page frame."""

    def after(self, *args, **kwargs):
        return self._host.after(*args, **kwargs)

    def update_idletasks(self, *args, **kwargs):
        return self._host.update_idletasks(*args, **kwargs)

    def focus_get(self):
        return self._host.focus_get()

    def winfo_toplevel(self):
        return self._host.winfo_toplevel()

    def winfo_ismapped(self) -> bool:
        try:
            return self.player_shell.winfo_ismapped()
        except Exception:
            return self._host.winfo_ismapped()

    def _process_bg_queue(self) -> None:
        """Drain background work on the UI thread (Tk is not thread-safe)."""
        try:
            while True:
                kind, payload = self._bg_queue.get_nowait()
                if kind == "folder_scan":
                    self._finish_folder_scan(payload)
                elif kind == "folder_size":
                    self._finish_folder_size(payload)
                elif kind == "thumbnail":
                    path, index, jpg = payload
                    self.clip_list.apply_thumbnail(index, path, jpg)
        except queue.Empty:
            pass
        self.after(100, self._process_bg_queue)

    @staticmethod
    def _same_folder(a: Path | None, b: Path) -> bool:
        if a is None:
            return False
        try:
            return Path(a).resolve() == Path(b).resolve()
        except OSError:
            return Path(a) == Path(b)

    def _finish_folder_scan(
        self, payload: tuple[Path, list[Path], str | None]
    ) -> None:
        folder, paths, error = payload
        if not self._same_folder(self.selected_folder, folder):
            return
        if error:
            self.folder_label.configure(text=f"{folder.name}\nScan failed: {error}")
            self._log(f"Folder scan failed: {error}")
            return
        self.video_paths = paths
        self._update_folder_label()
        self._rebuild_file_list()
        if self.video_paths:
            self._select_index(0, autoplay=False)
        self._log(f"Loaded {len(paths)} clip(s) from {folder.name}")

    def _finish_folder_size(self, payload: tuple[Path, int, int]) -> None:
        folder, count, total = payload
        if not self._same_folder(self.selected_folder, folder):
            return
        if len(self.video_paths) != count:
            return
        self.folder_label.configure(
            text=f"{folder.name}\n{count} clip(s) · {format_total_size(total)}"
        )

    def _bind_playback_keys(self) -> None:
        root = self.winfo_toplevel()
        for sequence in ("<space>", "<Key-l>", "<Key-L>"):
            root.bind(sequence, self._on_playback_key, add="+")

    def _bind_reset_hotkeys(self) -> None:
        root = self.winfo_toplevel()
        for sequence in ("<Key-Delete>", "<Key-BackSpace>", "<Key-KP_Delete>"):
            root.bind(sequence, self._on_reset_hotkey, add="+")

    def _bind_delete_hotkeys(self) -> None:
        root = self.winfo_toplevel()
        for sequence in (
            "<Alt-KeyPress-BackSpace>",
            "<Alt-KeyPress-Delete>",
            "<Option-KeyPress-BackSpace>",
            "<Option-KeyPress-Delete>",
        ):
            root.bind(sequence, self._on_delete_hotkey, add="+")

    def _on_delete_hotkey(self, event) -> str | None:
        if not self._dashboard_active() or not self.winfo_ismapped():
            return None
        widget = self.focus_get()
        if widget is not None:
            if widget == self.filename_entry:
                return None
            inner = getattr(self.filename_entry, "_entry", None)
            if widget == inner:
                return None
            try:
                if widget.winfo_class() in ("Entry", "TEntry", "CTkEntry", "Text", "CTkTextbox"):
                    return None
            except Exception:
                pass
            game_tag = self.token_panel._game_tag_entry
            if game_tag is not None and self._widget_is_descendant(widget, game_tag):
                return None
        self._delete_selected_clips()
        return "break"

    def _delete_selected_clips(self) -> None:
        if not self.video_paths:
            return
        targets = self._paths_for_selection()
        if not targets:
            return
        self.player.stop()
        first_idx = (
            self.video_paths.index(targets[0])
            if targets[0] in self.video_paths
            else 0
        )
        deleted = 0
        for path in targets:
            ok, msg = delete_clip(path)
            if not ok:
                self._log(msg)
                continue
            deleted += 1
            self._clip_picks.pop(self._picks_key(path), None)
            if path in self.video_paths:
                self.video_paths.remove(path)
        if deleted == 0:
            return
        self._rebuild_file_list()
        self._selected_indices = set()
        self._selection_anchor = None
        self._selected_index = None
        if self.video_paths:
            idx = min(first_idx, len(self.video_paths) - 1)
            self._select_index(max(idx, 0), autoplay=False)
        else:
            self.player.stop()
            self.filename_entry.delete(0, "end")
        self.status_label.configure(
            text=f"Deleted {deleted} clip(s). ⌥ Delete moves clips to Trash."
        )

    def _reset_clip_label(self) -> None:
        """Clear tags on the selection and set filename preview to game tag only."""
        self._on_token_pick("__clear__", "")

    def _on_reset_hotkey(self, event) -> str | None:
        if not self._dashboard_active() or not self.winfo_ismapped():
            return None
        widget = self.focus_get()
        if widget is not None:
            if widget == self.filename_entry:
                return None
            inner = getattr(self.filename_entry, "_entry", None)
            if widget == inner:
                return None
            try:
                if widget.winfo_class() in ("Entry", "TEntry", "Text", "CTkTextbox"):
                    return None
            except Exception:
                pass
            game_tag = self.token_panel._game_tag_entry
            if game_tag is not None and self._widget_is_descendant(widget, game_tag):
                return None
        self._reset_clip_label()
        return "break"

    def _dashboard_active(self) -> bool:
        try:
            if self.gate_frame.winfo_ismapped():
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
        )
        top = self.winfo_toplevel()
        for sequence in sequences:
            tk.Misc.bind_all(top, sequence, self._on_dashboard_return, add="+")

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
        self._refresh_clip_info()

    def _refresh_clip_info(self) -> None:
        if hasattr(self, "clip_info_panel"):
            self.clip_info_panel.set_clip(self._current_path())

    def begin_session(self) -> None:
        self._show_workspace()

    def on_navigate(self) -> None:
        self._show_workspace()

    def _show_gate(self) -> None:
        for part in self._dashboard_parts:
            part.grid_remove()
        self.gate_frame.grid(
            row=0,
            column=self.COL_LEFT,
            columnspan=3,
            rowspan=4,
            sticky="nsew",
        )

    def _show_workspace(self) -> None:
        self.gate_frame.grid_remove()
        self.dashboard_header.grid_remove()
        for part in self._dashboard_parts[1:]:
            part.grid()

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
        self.video_paths = []
        self._clip_picks.clear()
        self.folder_label.configure(text=f"{folder.name}\nScanning clips…")
        self._rebuild_file_list()
        self._show_workspace()

        def work() -> None:
            try:
                scanned = scan_folder(folder)
                paths = [v.path for v in scanned]
                self._bg_queue.put(("folder_scan", (folder, paths, None)))
            except Exception as exc:
                self._bg_queue.put(("folder_scan", (folder, [], str(exc))))

        threading.Thread(target=work, daemon=True).start()

    def _update_folder_label(self, scanned=None) -> None:
        if not self.selected_folder:
            self.folder_label.configure(text="No folder loaded")
            return
        count = len(self.video_paths)
        self.folder_label.configure(
            text=f"{self.selected_folder.name}\n{count} clip(s) · …"
        )
        paths = list(self.video_paths)
        folder = self.selected_folder

        def work() -> None:
            try:
                total = folder_total_bytes(folder, paths)
                self._bg_queue.put(("folder_size", (folder, count, total)))
            except Exception:
                self._bg_queue.put(("folder_size", (folder, count, 0)))

        threading.Thread(target=work, daemon=True).start()

    def refresh(self) -> None:
        profile = self.get_profile_snapshot()
        self.token_panel.load_profile(profile)
        self._rebind_tag_hotkeys(profile)
        if hasattr(self, "setup_profile_label"):
            name = (profile.profile_name or "Default").strip()
            self.setup_profile_label.configure(text=f"Active setup: {name}")
        self._update_clip_tag_bubbles()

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
            self._host,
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
        reserved_reset_keys = frozenset({"delete", "backspace", "kp_delete"})
        for key, target in profile.tag_hotkeys.items():
            if key.lower() in reserved_reset_keys:
                continue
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
            if not self.dashboard_header.winfo_ismapped():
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
        self._update_clip_tag_bubbles()

    def _update_clip_tag_bubbles(self) -> None:
        if not hasattr(self, "clip_tag_bubbles"):
            return
        profile = self._active_profile()
        self.clip_tag_bubbles.update_from(profile, self._tag_picks)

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
        if value in ("", CLEAR_ALL_SLOT):
            self.status_label.configure(
                text=f"Cleared all {self._slot_label(slot_key)} tags — Apply rename when ready."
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

    def _apply_manual_rename(self, *, advance: bool = False) -> None:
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
        renamed = 0
        advance_from: Path | None = None
        for path in list(paths):
            picks = self._picks_for_path(path)
            built = build_draft_filename(profile, picks, path.suffix or ".mp4")
            name = built if built else new_name
            if not Path(name).suffix and path.suffix:
                name = f"{name}{path.suffix}"
            target = self._rename_path_quiet(
                path,
                name,
                advance=False,
                refresh_list=False,
            )
            if target is not None:
                renamed += 1
                if advance_from is None:
                    advance_from = target
        if renamed:
            self._rebuild_file_list()
            self._update_clip_highlighting()
            if self._selected_index is not None and 0 <= self._selected_index < len(
                self.video_paths
            ):
                self._load_clip(
                    self.video_paths[self._selected_index], autoplay=False
                )
                self._show_filename_preview()
        self.status_label.configure(
            text=f"Renamed {renamed} of {len(paths)} selected clip(s) from tags."
        )
        if advance and advance_from is not None:
            self._advance_to_next_clip(from_path=advance_from)

    def _rename_path_quiet(
        self,
        path: Path,
        new_name: str,
        log_message: str | None = None,
        *,
        advance: bool = False,
        refresh_list: bool = True,
    ) -> Path | None:
        if Path(new_name).name != new_name or "/" in new_name or "\\" in new_name:
            self._log(f"Skip {path.name}: invalid filename.")
            return None
        if not Path(new_name).suffix and path.suffix:
            new_name = f"{new_name}{path.suffix}"

        target = unique_path(path.parent / new_name)
        if target.resolve() == path.resolve():
            return None
        try:
            path.rename(target)
        except OSError as exc:
            self._log(f"Rename failed for {path.name}: {exc}")
            return None

        self._migrate_clip_picks(path, target)
        if path in self.video_paths:
            idx = self.video_paths.index(path)
            self.video_paths[idx] = target
        if refresh_list:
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
        return target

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
        self.clip_list.set_paths(self.video_paths)
        self._update_clip_highlighting()

    def _modifier_multiselect(self, event) -> bool:
        state = getattr(event, "state", 0)
        return (
            bool(state & 0x0004)
            or bool(state & 0x0008)
            or bool(state & 0x0010)
            or bool(state & 0x20000)
            or bool(state & 0x80000)
        )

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
        self.clip_list.set_selection(self._selected_indices)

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

    def _log(self, message: str) -> None:
        if hasattr(self, "status_label"):
            self.status_label.configure(text=message)
        self.update_idletasks()


# Backwards-compatible import name
ProcessVideosPage = TaggingDashboardPage
