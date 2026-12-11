from __future__ import annotations

from collections.abc import Callable
from uuid import uuid4

import customtkinter as ctk

from app.core.client_profile import DEFAULT_NAMING_TEMPLATE, ClientProfile
from app.core.profile_store import (
    delete_profile,
    get_active_profile_id,
    list_profiles,
    load_profile,
    save_profile,
    set_active_profile_id,
)
from app.ui.scroll_bind import bind_trackpad_scroll
from app.ui.widgets.action_labels_panel import ActionLabelsPanel
from app.ui.widgets.filename_structure_panel import FilenameStructurePanel
from app.ui.widgets.roster_reference_panel import RosterReferencePanel


class SessionSetupPage(ctk.CTkFrame):
    """Reference profile for Process Videos — tags, filename structure, rosters, actions."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        get_profile: Callable[[], ClientProfile] | None = None,
        on_profile_saved: Callable[[ClientProfile], None] | None = None,
        session=None,
        on_session_saved=None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        if get_profile is None and session is not None:
            get_profile = lambda: session  # noqa: E731
        if on_profile_saved is None and on_session_saved is not None:
            on_profile_saved = on_session_saved
        self.get_profile = get_profile or (lambda: ClientProfile())
        self.on_profile_saved = on_profile_saved
        self.profile = ClientProfile.from_dict(self.get_profile().to_dict())
        self._profile_map: dict[str, ClientProfile] = {}

        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(4, weight=1)

        header = ctk.CTkFrame(self, fg_color="transparent")
        header.grid(row=0, column=0, sticky="ew", padx=32, pady=(32, 0))
        header.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            header,
            text="Sport Profile",
            font=ctk.CTkFont(size=28, weight="bold"),
        ).grid(row=0, column=0, sticky="w")

        ctk.CTkButton(
            header, text="Save Profile", width=120, command=self._save_profile
        ).grid(row=0, column=1, padx=(8, 0))
        ctk.CTkButton(
            header, text="New Profile", width=110, command=self._new_profile
        ).grid(row=0, column=2)

        ctk.CTkLabel(
            self,
            text="Defines game tag, filename pattern, token values, rosters, and action labels for the Tagging Dashboard.",
            font=ctk.CTkFont(size=14),
            text_color=("gray40", "gray60"),
        ).grid(row=1, column=0, sticky="w", padx=32, pady=(8, 8))

        self.reference_label = ctk.CTkLabel(
            self,
            text="",
            font=ctk.CTkFont(size=13),
            text_color=("gray30", "gray70"),
            anchor="w",
            justify="left",
            wraplength=900,
        )
        self.reference_label.grid(row=2, column=0, sticky="ew", padx=32, pady=(0, 8))

        selector = ctk.CTkFrame(self)
        selector.grid(row=3, column=0, sticky="new", padx=32, pady=(0, 8))
        selector.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(selector, text="Active profile", anchor="w").grid(
            row=0, column=0, sticky="w", padx=16, pady=12
        )
        self.profile_menu = ctk.CTkOptionMenu(
            selector, values=["(none)"], command=self._on_profile_selected, width=280
        )
        self.profile_menu.grid(row=0, column=1, sticky="w", padx=(0, 8), pady=12)
        ctk.CTkButton(
            selector,
            text="Delete",
            width=80,
            fg_color=("gray75", "gray30"),
            hover_color=("gray65", "gray40"),
            text_color=("gray10", "gray90"),
            command=self._delete_profile,
        ).grid(row=0, column=2, padx=(0, 16), pady=12)

        scroll = ctk.CTkScrollableFrame(self, fg_color="transparent")
        scroll.grid(row=4, column=0, sticky="nsew", padx=24, pady=(0, 24))
        scroll.grid_columnconfigure(0, weight=1)

        meta = ctk.CTkFrame(scroll)
        meta.grid(row=0, column=0, sticky="ew", padx=8, pady=(0, 12))
        meta.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            meta, text="Profile details", font=ctk.CTkFont(size=18, weight="bold")
        ).grid(row=0, column=0, columnspan=2, sticky="w", padx=20, pady=(16, 12))

        ctk.CTkLabel(meta, text="Client name", anchor="w").grid(
            row=1, column=0, sticky="w", padx=20, pady=(0, 8)
        )
        self.client_name_entry = ctk.CTkEntry(meta, placeholder_text="e.g. Northwestern MBB")
        self.client_name_entry.grid(row=1, column=1, sticky="ew", padx=(0, 20), pady=(0, 16))

        self.filename_panel = FilenameStructurePanel(
            scroll,
            on_change=self._update_preview,
            get_roster_names=self._roster_names_for_import,
            get_roster_numbers=self._roster_numbers_for_import,
            get_action_labels=self._action_labels_for_import,
        )
        self.filename_panel.grid(row=1, column=0, sticky="ew", padx=8, pady=(0, 12))

        self.roster_panel = RosterReferencePanel(
            scroll,
            profile=self.profile,
            on_change=self._update_preview,
        )
        self.roster_panel.grid(row=2, column=0, sticky="ew", padx=8, pady=(0, 12))

        self.action_panel = ActionLabelsPanel(scroll)
        self.action_panel.grid(row=3, column=0, sticky="ew", padx=8, pady=(0, 12))

        self.status_label = ctk.CTkLabel(
            scroll,
            text="",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
        )
        self.status_label.grid(row=4, column=0, sticky="w", padx=8, pady=(0, 8))

        bind_trackpad_scroll(scroll)
        self.refresh()

    def _roster_names_for_import(self) -> list[str]:
        return self.roster_panel.roster_last_names()

    def _roster_numbers_for_import(self) -> list[str]:
        return self.roster_panel.roster_numbers()

    def _action_labels_for_import(self) -> list[str]:
        labels = self.action_panel.collect_labels()
        return sorted({v.strip() for v in labels.values() if v.strip()})

    def refresh(self) -> None:
        self._reload_profile_menu()
        active_id = get_active_profile_id()
        profile = load_profile(active_id) if active_id else None
        if profile is None:
            profile = self.get_profile()
        self._load_profile_into_form(profile)

    def _reload_profile_menu(self) -> None:
        profiles = list_profiles()
        self._profile_map = {p.profile_name: p for p in profiles}
        names = list(self._profile_map.keys()) or ["(none)"]
        self.profile_menu.configure(values=names)
        active = load_profile(get_active_profile_id())
        if active and active.profile_name in names:
            self.profile_menu.set(active.profile_name)

    def _load_profile_into_form(self, profile: ClientProfile) -> None:
        self.profile = ClientProfile.from_dict(profile.to_dict())
        self.client_name_entry.delete(0, "end")
        self.client_name_entry.insert(0, self.profile.profile_name)
        self.filename_panel.load_from_profile(self.profile, notify=False)
        self.roster_panel.apply_profile(self.profile)
        self.action_panel.load_labels(self.profile.action_labels)
        self._update_preview()

    def _on_profile_selected(self, profile_name: str) -> None:
        profile = self._profile_map.get(profile_name)
        if not profile:
            return
        self._load_profile_into_form(profile)
        set_active_profile_id(profile.id)

    def _new_profile(self) -> None:
        profile = ClientProfile(
            id=uuid4().hex[:12],
            profile_name="New Client",
            naming_template=DEFAULT_NAMING_TEMPLATE,
        )
        save_profile(profile)
        set_active_profile_id(profile.id)
        self._reload_profile_menu()
        self.profile_menu.set(profile.profile_name)
        self._load_profile_into_form(profile)

    def _delete_profile(self) -> None:
        if not self.profile.id:
            return
        delete_profile(self.profile.id)
        remaining = list_profiles()
        if remaining:
            set_active_profile_id(remaining[0].id)
            self._load_profile_into_form(remaining[0])
        else:
            self._new_profile()
        self._reload_profile_menu()

    def _update_preview(self) -> None:
        self.profile.profile_name = self.client_name_entry.get().strip()
        self.filename_panel.apply_to_profile(self.profile)
        self.roster_panel.apply_to_profile(self.profile)
        self.filename_panel.update_preview(self.profile)
        preview = self.profile.preview_filename()
        self.reference_label.configure(
            text=(
                f"Tagging Dashboard will use · Game tag: {self.profile.build_game_tag() or '(empty)'} · "
                f"Pattern: {self.profile.naming_template} · Example file: {preview}"
            )
        )

    def _collect_profile_from_form(self) -> ClientProfile:
        self.profile.profile_name = self.client_name_entry.get().strip() or "Unnamed Client"
        self.filename_panel.apply_to_profile(self.profile)
        self.roster_panel.apply_to_profile(self.profile)
        self.profile.naming_template = (
            self.profile.naming_template or DEFAULT_NAMING_TEMPLATE
        )
        self.profile.action_labels = self.action_panel.collect_labels()
        return self.profile

    def get_profile_snapshot(self) -> ClientProfile:
        draft = ClientProfile.from_dict(self.profile.to_dict())
        draft.profile_name = self.client_name_entry.get().strip()
        self.filename_panel.apply_to_profile(draft)
        self.roster_panel.apply_to_profile(draft)
        draft.action_labels = self.action_panel.collect_labels()
        return draft

    def _save_profile(self) -> None:
        profile = self._collect_profile_from_form()
        save_profile(profile)
        set_active_profile_id(profile.id)
        self.profile = profile
        if self.on_profile_saved:
            self.on_profile_saved(profile)
        self._reload_profile_menu()
        self.profile_menu.set(profile.profile_name)
        self._update_preview()
        self.status_label.configure(
            text=f"Saved profile \"{profile.profile_name}\".",
            text_color=("#2ecc71", "#27ae60"),
        )
