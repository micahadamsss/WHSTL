from __future__ import annotations

from collections.abc import Callable
from tkinter import simpledialog
from uuid import uuid4

import customtkinter as ctk

from app.core.client_profile import DEFAULT_NAMING_TEMPLATE, ClientProfile
from app.core.filename_structure import normalize_tag_separator
from app.core.game_tag import GameTagPart, default_game_tag_parts
from app.core.profile_store import (
    delete_profile,
    get_active_profile_id,
    list_profiles,
    load_profile,
    save_profile,
    set_active_profile_id,
)
from app.ui.scroll_bind import refresh_trackpad_scroll
from app.ui.widgets.labeling_guide_panel import LabelingGuidePanel
from app.ui.theme_tokens import MINT, PILL_MINT_BG
from app.ui.widgets.filename_structure_builder import FilenameStructureBuilder
from app.ui.widgets.slot_values_editor import SlotValuesEditor

LABELING_GUIDE_TAB = "Labeling Guide"
STRUCTURE_TAB = "Filename Structure"
DESCRIPTORS_TAB = "Descriptors"
BUILTIN_TABS = (
    "Game Tag",
    "Period",
    "Player",
    "Action",
    "Shot Ranking",
    DESCRIPTORS_TAB,
    "Misc",
)


class TaggingSetupDialog(ctk.CTkToplevel):
    """Popup: filename structure + tag value tabs."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        profile: ClientProfile,
        on_saved: Callable[[ClientProfile], None] | None = None,
        on_live_change: Callable[[ClientProfile], None] | None = None,
    ) -> None:
        super().__init__(master)
        self._on_saved = on_saved
        self._on_live_change = on_live_change
        self.profile = ClientProfile.from_dict(profile.to_dict())
        self._setups: dict[str, ClientProfile] = {}
        self._custom_editors: dict[str, SlotValuesEditor] = {}
        self._save_btn_defaults: dict[str, object] = {}

        self.title("Tagging Setup")
        self.geometry("980x800")
        self.minsize(860, 680)
        self.transient(master.winfo_toplevel())
        self.after(80, self._modal)

        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(1, weight=1)

        top = ctk.CTkFrame(self, fg_color="transparent")
        top.grid(row=0, column=0, sticky="ew", padx=16, pady=(14, 6))
        ctk.CTkLabel(
            top,
            text="Saved setup",
            anchor="w",
        ).pack(side="left", padx=(0, 8))
        self.setup_menu = ctk.CTkOptionMenu(
            top, values=["Default"], width=280, command=self._pick_setup
        )
        self.setup_menu.pack(side="left")

        body = ctk.CTkFrame(self, fg_color="transparent")
        body.grid(row=1, column=0, sticky="nsew", padx=16, pady=8)
        body.grid_columnconfigure(0, weight=1)
        body.grid_rowconfigure(0, weight=1)

        self.tabs = ctk.CTkTabview(body)
        self.tabs.grid(row=0, column=0, sticky="nsew")
        for name in (LABELING_GUIDE_TAB, STRUCTURE_TAB, *BUILTIN_TABS):
            self.tabs.add(name)

        self._build_labeling_guide_tab()
        self._build_structure_tab()
        self._build_game_tab()
        self._build_period_tab()
        self._build_player_tab()
        self._build_action_tab()
        self._build_shot_tab()
        self._build_descriptors_tab()
        self._build_misc_tab()
        self.tabs.set(LABELING_GUIDE_TAB)

        foot = ctk.CTkFrame(self, fg_color="transparent")
        foot.grid(row=2, column=0, sticky="ew", padx=16, pady=(0, 14))
        self.save_btn = ctk.CTkButton(foot, text="Save", width=88, command=self._save)
        self.save_btn.pack(side="left", padx=4)
        self._save_btn_defaults = {
            "text": "Save",
            "fg_color": self.save_btn.cget("fg_color"),
            "hover_color": self.save_btn.cget("hover_color"),
            "text_color": self.save_btn.cget("text_color"),
        }
        ctk.CTkButton(
            foot,
            text="Save as new…",
            width=110,
            fg_color=("gray80", "gray30"),
            command=self._save_as_new,
        ).pack(side="left", padx=4)
        ctk.CTkButton(
            foot,
            text="Delete",
            width=88,
            fg_color=("gray75", "gray30"),
            command=self._delete,
        ).pack(side="left", padx=4)
        ctk.CTkButton(
            foot,
            text="Close",
            width=88,
            fg_color=("gray80", "gray30"),
            command=self.destroy,
        ).pack(side="right", padx=4)

        self._reload_setups()
        self.load_profile(self.profile)

    def _modal(self) -> None:
        try:
            self.grab_set()
        except Exception:
            pass
        self.focus_force()

    def _build_labeling_guide_tab(self) -> None:
        tab = self.tabs.tab(LABELING_GUIDE_TAB)
        scroll = self._make_tab_scroll(tab)
        LabelingGuidePanel(scroll).pack(fill="both", expand=True, padx=8, pady=4)

    def _build_structure_tab(self) -> None:
        tab = self.tabs.tab(STRUCTURE_TAB)
        tab.grid_columnconfigure(0, weight=1)

        scroll = ctk.CTkScrollableFrame(tab, fg_color="transparent")
        scroll.pack(fill="both", expand=True, padx=4, pady=8)
        scroll.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            scroll,
            text="Filename structure",
            font=ctk.CTkFont(size=20, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", pady=(4, 4))

        ctk.CTkLabel(
            scroll,
            text="This order becomes each clip’s new name. Configure tag values on the other tabs.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            wraplength=720,
            justify="left",
            anchor="w",
        ).grid(row=1, column=0, sticky="w", pady=(0, 12))

        sep_row = ctk.CTkFrame(scroll, fg_color="transparent")
        sep_row.grid(row=2, column=0, sticky="ew", pady=(0, 8))
        ctk.CTkLabel(sep_row, text="Between tags", anchor="w").pack(
            side="left", padx=(0, 10)
        )
        self._sep_labels = {
            "Underscore (_)": "_",
            "Space (␣)": " ",
            "Dash (-)": "-",
            "Dot (.)": ".",
        }
        self.separator_menu = ctk.CTkOptionMenu(
            sep_row,
            values=list(self._sep_labels.keys()),
            command=self._on_separator_change,
            width=160,
        )
        self.separator_menu.pack(side="left")

        self.structure = FilenameStructureBuilder(
            scroll, on_change=self._live_change, show_heading=False
        )
        self.structure.grid(row=3, column=0, sticky="ew")

        self.example_label = ctk.CTkLabel(
            scroll,
            text="",
            anchor="w",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
        )
        self.example_label.grid(row=4, column=0, sticky="w", pady=(12, 10))

        nav = ctk.CTkFrame(scroll, fg_color=("gray92", "gray20"))
        nav.grid(row=5, column=0, sticky="ew", pady=(0, 8))
        ctk.CTkLabel(
            nav,
            text="Edit tag values",
            font=ctk.CTkFont(size=13, weight="bold"),
        ).pack(anchor="w", padx=10, pady=(10, 4))
        self._nav_row = ctk.CTkFrame(nav, fg_color="transparent")
        self._nav_row.pack(fill="x", padx=8, pady=(0, 10))
        self._rebuild_nav()
        refresh_trackpad_scroll(scroll)

    def _make_tab_scroll(self, tab: ctk.CTkFrame) -> ctk.CTkScrollableFrame:
        tab.grid_columnconfigure(0, weight=1)
        tab.grid_rowconfigure(0, weight=1)
        scroll = ctk.CTkScrollableFrame(tab, fg_color="transparent")
        scroll.grid(row=0, column=0, sticky="nsew", padx=4, pady=8)
        scroll.grid_columnconfigure(0, weight=1)
        refresh_trackpad_scroll(scroll)
        return scroll

    def _rebuild_nav(self) -> None:
        for w in self._nav_row.winfo_children():
            w.destroy()
        for name in (LABELING_GUIDE_TAB, STRUCTURE_TAB, *BUILTIN_TABS, *self._custom_editors.keys()):
            ctk.CTkButton(
                self._nav_row,
                text=name,
                height=28,
                fg_color=("gray80", "gray32"),
                command=lambda n=name: self.tabs.set(n),
            ).pack(side="left", padx=3, pady=2)

    def _build_game_tab(self) -> None:
        tab = self.tabs.tab("Game Tag")
        scroll = self._make_tab_scroll(tab)
        ctk.CTkLabel(scroll, text="Game tag prefix", anchor="w").pack(
            anchor="w", padx=14, pady=(14, 4)
        )
        self.game_tag_entry = ctk.CTkEntry(scroll)
        self.game_tag_entry.pack(fill="x", padx=14, pady=(0, 14))
        self.game_tag_entry.bind("<KeyRelease>", lambda _e: self._live_change())

    def _build_period_tab(self) -> None:
        tab = self.tabs.tab("Period")
        scroll = self._make_tab_scroll(tab)
        self.period_editor = SlotValuesEditor(
            scroll, title="Period", on_change=self._live_change, show_hotkeys=True
        )
        self.period_editor.pack(fill="both", expand=True, padx=8, pady=8)

    def _on_separator_change(self, label: str) -> None:
        sep = self._sep_labels.get(label, "_")
        self.structure.set_separator(sep)
        self._live_change()

    def _set_separator_menu(self, sep: str) -> None:
        for label, value in self._sep_labels.items():
            if value == sep:
                self.separator_menu.set(label)
                return
        self.separator_menu.set("Underscore (_)")

    def _build_player_tab(self) -> None:
        tab = self.tabs.tab("Player")
        scroll = self._make_tab_scroll(tab)
        ctk.CTkLabel(
            scroll,
            text="Each button is one Player tag (e.g. 03 WEST, 04 PRATT). No link between jersey # and name.",
            wraplength=520,
            justify="left",
            text_color=("gray40", "gray60"),
        ).pack(anchor="w", padx=14, pady=(14, 8))
        self.player_editor = SlotValuesEditor(
            scroll, title="Player buttons", on_change=self._live_change, show_hotkeys=True
        )
        self.player_editor.pack(fill="both", expand=True, padx=8, pady=8)

    def _build_action_tab(self) -> None:
        tab = self.tabs.tab("Action")
        scroll = self._make_tab_scroll(tab)
        ctk.CTkLabel(
            scroll,
            text="Each row is one action button on the dashboard. Tag text and hotkey live together.",
            wraplength=520,
            justify="left",
            text_color=("gray40", "gray60"),
        ).pack(anchor="w", padx=14, pady=(14, 8))
        self.action_editor = SlotValuesEditor(
            scroll,
            title="Action tags",
            on_change=self._live_change,
            show_hotkeys=True,
        )
        self.action_editor.pack(fill="x", padx=8, pady=8)

    def _build_shot_tab(self) -> None:
        tab = self.tabs.tab("Shot Ranking")
        scroll = self._make_tab_scroll(tab)
        self.shot_editor = SlotValuesEditor(
            scroll, title="Shot ranking", on_change=self._live_change, show_hotkeys=True
        )
        self.shot_editor.pack(fill="x", padx=8, pady=8)

    def _build_descriptors_tab(self) -> None:
        tab = self.tabs.tab(DESCRIPTORS_TAB)
        scroll = self._make_tab_scroll(tab)
        ctk.CTkLabel(
            scroll,
            text="Optional descriptor buttons (e.g. angle, emotion). Add values when you are ready.",
            wraplength=520,
            justify="left",
            text_color=("gray40", "gray60"),
        ).pack(anchor="w", padx=14, pady=(14, 8))
        self.descriptors_editor = SlotValuesEditor(
            scroll, title="Descriptors", on_change=self._live_change, show_hotkeys=True
        )
        self.descriptors_editor.pack(fill="x", padx=8, pady=8)

    def _structure_custom_tags(self) -> list[str]:
        names = [DESCRIPTORS_TAB]
        names.extend(n for n in self._custom_editors if n != DESCRIPTORS_TAB)
        return names

    def _build_misc_tab(self) -> None:
        tab = self.tabs.tab("Misc")
        scroll = self._make_tab_scroll(tab)
        ctk.CTkLabel(
            scroll,
            text="Add a new tag — it appears in the structure palette and gets its own tab.",
            wraplength=520,
            justify="left",
            text_color=("gray40", "gray60"),
        ).pack(anchor="w", padx=14, pady=(14, 8))
        row = ctk.CTkFrame(scroll, fg_color="transparent")
        row.pack(fill="x", padx=14)
        self.new_tag_entry = ctk.CTkEntry(row, placeholder_text="New tag name")
        self.new_tag_entry.pack(side="left", fill="x", expand=True, padx=(0, 8))
        ctk.CTkButton(row, text="Add tag", width=96, command=self._add_custom_tag).pack(
            side="left"
        )

    def _add_custom_tag(self, name: str = "") -> None:
        name = (name or self.new_tag_entry.get()).strip()
        if not name or name in self._custom_editors:
            return
        if name in BUILTIN_TABS or name in (STRUCTURE_TAB, LABELING_GUIDE_TAB, DESCRIPTORS_TAB):
            return
        self.new_tag_entry.delete(0, "end")
        self.tabs.add(name)
        scroll = self._make_tab_scroll(self.tabs.tab(name))
        editor = SlotValuesEditor(scroll, on_change=self._live_change)
        editor.pack(fill="x", padx=8, pady=8)
        self._custom_editors[name] = editor
        self.structure.set_custom_tags(self._structure_custom_tags())
        self._rebuild_nav()
        self._live_change()

    def _clear_custom_tabs(self) -> None:
        for name in list(self._custom_editors.keys()):
            try:
                self.tabs.delete(name)
            except Exception:
                pass
        self._custom_editors.clear()
        self._rebuild_nav()

    def _reload_setups(self) -> None:
        profiles = list_profiles()
        self._setups = {p.profile_name: p for p in profiles}
        names = list(self._setups.keys()) or ["Default setup"]
        self.setup_menu.configure(values=names)
        active = load_profile(get_active_profile_id())
        if active and active.profile_name in names:
            self.setup_menu.set(active.profile_name)
        elif names:
            self.setup_menu.set(names[0])

    def _pick_setup(self, name: str) -> None:
        profile = self._setups.get(name)
        if profile:
            self.load_profile(profile)

    def load_profile(self, profile: ClientProfile) -> None:
        self.profile = ClientProfile.from_dict(profile.to_dict())
        self.game_tag_entry.delete(0, "end")
        tag = self.profile.build_game_tag()
        if tag:
            self.game_tag_entry.insert(0, tag)

        self._clear_custom_tabs()
        for group_name, values in self.profile.custom_tag_groups.items():
            if group_name == DESCRIPTORS_TAB:
                continue
            self._add_custom_tag(group_name)
            if group_name in self._custom_editors:
                self._custom_editors[group_name].load_values(values)

        self.descriptors_editor.load_values(
            self.profile.custom_tag_groups.get(DESCRIPTORS_TAB, [])
        )
        self.structure.set_custom_tags(self._structure_custom_tags())
        sep = normalize_tag_separator(self.profile.filename_tag_separator)
        self.structure.set_separator(sep)
        self._set_separator_menu(sep)
        self.structure.set_from_template(
            self.profile.naming_template or DEFAULT_NAMING_TEMPLATE
        )

        slots = self.profile.naming_slots
        hotkeys = self.profile.tag_hotkeys
        self.period_editor.load_values(
            slots.get("period", []),
            {k: v for k, v in hotkeys.items() if v.startswith("period:")},
        )
        player_values = list(slots.get("player", []))
        if not player_values:
            for num, name in zip(slots.get("number", []), slots.get("last_name", [])):
                player_values.append(f"{num} {name}".strip())
        self.player_editor.load_values(
            player_values,
            {k: v for k, v in hotkeys.items() if v.startswith("player:")},
        )
        self.action_editor.load_values(
            slots.get("action", []),
            {k: v for k, v in hotkeys.items() if v.startswith("action:")},
        )
        self.shot_editor.load_values(
            slots.get("shot_ranking", []),
            {k: v for k, v in hotkeys.items() if v.startswith("shot_ranking:")},
        )
        self._rebuild_nav()
        self._refresh_example()

    def apply_to_profile(self, profile: ClientProfile) -> None:
        value = self.game_tag_entry.get().strip()
        if value:
            profile.game_tag_parts = [GameTagPart(label="Game tag", value=value)]
        else:
            profile.game_tag_parts = default_game_tag_parts()
        profile.naming_template = (
            self.structure.get_template() or DEFAULT_NAMING_TEMPLATE
        )
        profile.filename_tag_separator = normalize_tag_separator(
            self.structure.get_separator()
        )
        profile.naming_slots["period"] = self.period_editor.collect_values()
        profile.naming_slots["player"] = self.player_editor.collect_values()
        profile.naming_slots["number"] = []
        profile.naming_slots["last_name"] = []
        profile.naming_slots["action"] = self.action_editor.collect_values()
        profile.naming_slots["shot_ranking"] = self.shot_editor.collect_values()
        profile.custom_tag_groups = {
            n: ed.collect_values()
            for n, ed in self._custom_editors.items()
            if ed.collect_values()
        }
        descriptors = self.descriptors_editor.collect_values()
        if descriptors:
            profile.custom_tag_groups[DESCRIPTORS_TAB] = descriptors
        elif DESCRIPTORS_TAB in profile.custom_tag_groups:
            del profile.custom_tag_groups[DESCRIPTORS_TAB]
        hotkeys: dict[str, str] = {}
        hotkeys.update(self.period_editor.collect_hotkeys("period"))
        hotkeys.update(self.player_editor.collect_hotkeys("player"))
        hotkeys.update(self.action_editor.collect_hotkeys("action"))
        hotkeys.update(self.shot_editor.collect_hotkeys("shot_ranking"))
        hotkeys.update(self.descriptors_editor.collect_hotkeys(f"misc:{DESCRIPTORS_TAB}"))
        for n, ed in self._custom_editors.items():
            hotkeys.update(ed.collect_hotkeys(f"misc:{n}"))
        profile.tag_hotkeys = hotkeys
        action_values = profile.naming_slots.get("action", [])
        profile.action_labels = {
            v.strip().upper(): v.strip() for v in action_values if v.strip()
        }

        if not profile.naming_slots.get("player"):
            profile.naming_slots["player"] = profile.button_values_for_slot("player")
        if not profile.naming_slots.get("action"):
            profile.naming_slots["action"] = profile.button_values_for_slot("action")

    def collect_snapshot(self, base: ClientProfile) -> ClientProfile:
        draft = ClientProfile.from_dict(base.to_dict())
        self.apply_to_profile(draft)
        return draft

    def _mark_save_dirty(self) -> None:
        if not hasattr(self, "save_btn"):
            return
        self.save_btn.configure(
            text=self._save_btn_defaults.get("text", "Save"),
            fg_color=self._save_btn_defaults.get("fg_color"),
            hover_color=self._save_btn_defaults.get("hover_color"),
            text_color=self._save_btn_defaults.get("text_color"),
        )

    def _mark_save_pristine(self) -> None:
        if not hasattr(self, "save_btn"):
            return
        self.save_btn.configure(
            text="Saved",
            fg_color=PILL_MINT_BG,
            hover_color=PILL_MINT_BG,
            text_color=MINT,
        )

    def _live_change(self) -> None:
        self._mark_save_dirty()
        self._refresh_example()
        if self._on_live_change:
            self._on_live_change(self.collect_snapshot(self.profile))

    def _refresh_example(self) -> None:
        draft = self.collect_snapshot(self.profile)
        self.example_label.configure(text=f"Example filename: {draft.preview_filename()}")

    def _save(self) -> None:
        profile = self.collect_snapshot(self.profile)
        save_profile(profile)
        set_active_profile_id(profile.id)
        self.profile = profile
        self._reload_setups()
        self.setup_menu.set(profile.profile_name)
        if self._on_saved:
            self._on_saved(profile)
        self._mark_save_pristine()

    def _save_as_new(self) -> None:
        name = simpledialog.askstring(
            "Save as new",
            "Setup name:",
            initialvalue="New setup",
            parent=self,
        )
        if not (name or "").strip():
            return
        profile = self.collect_snapshot(ClientProfile())
        profile.id = uuid4().hex[:12]
        profile.profile_name = name.strip()
        save_profile(profile)
        set_active_profile_id(profile.id)
        self.profile = profile
        self._reload_setups()
        self.setup_menu.set(profile.profile_name)
        if self._on_saved:
            self._on_saved(profile)

    def _delete(self) -> None:
        if not self.profile.id:
            return
        delete_profile(self.profile.id)
        remaining = list_profiles()
        if remaining:
            self.load_profile(remaining[0])
            set_active_profile_id(remaining[0].id)
        else:
            fresh = ClientProfile(profile_name="Default setup")
            save_profile(fresh)
            set_active_profile_id(fresh.id)
            self.load_profile(fresh)
        self._reload_setups()
        if self._on_saved:
            self._on_saved(self.profile)


def open_tagging_setup_dialog(
    master: ctk.CTkBaseClass,
    profile: ClientProfile,
    on_saved: Callable[[ClientProfile], None] | None = None,
    on_live_change: Callable[[ClientProfile], None] | None = None,
) -> TaggingSetupDialog:
    return TaggingSetupDialog(
        master, profile, on_saved=on_saved, on_live_change=on_live_change
    )