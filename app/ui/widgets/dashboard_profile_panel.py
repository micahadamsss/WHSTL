from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.ui.widgets.action_labels_panel import ActionLabelsPanel
from app.ui.widgets.filename_structure_panel import FilenameStructurePanel
from app.ui.widgets.roster_reference_panel import RosterReferencePanel


class DashboardProfilePanel(ctk.CTkFrame):
    """Game tag, filename pattern, rosters, and action labels."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_change: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.on_change = on_change
        self._profile = ClientProfile()
        self.grid_columnconfigure(0, weight=1)

        meta = ctk.CTkFrame(self)
        meta.grid(row=0, column=0, sticky="ew", pady=(0, 8))
        meta.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(meta, text="Client name", anchor="w").grid(
            row=0, column=0, sticky="w", padx=12, pady=(8, 8)
        )
        self.client_name_entry = ctk.CTkEntry(
            meta, placeholder_text="e.g. Northwestern MBB"
        )
        self.client_name_entry.grid(row=0, column=1, sticky="ew", padx=(0, 12), pady=(8, 8))
        self.client_name_entry.bind("<KeyRelease>", lambda _e: self._notify())

        self.filename_panel = FilenameStructurePanel(
            self,
            on_change=self._notify,
            get_roster_names=self.roster_last_names,
            get_roster_numbers=self.roster_numbers,
            get_action_labels=self.action_label_values,
        )
        self.filename_panel.grid(row=1, column=0, sticky="ew", pady=(0, 8))

        self.roster_panel = RosterReferencePanel(
            self,
            profile=self._profile,
            on_change=self._notify,
        )
        self.roster_panel.grid(row=2, column=0, sticky="ew", pady=(0, 8))

        self.action_panel = ActionLabelsPanel(self)
        self.action_panel.grid(row=3, column=0, sticky="ew", pady=(0, 8))

        self.preview_label = ctk.CTkLabel(
            self,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=("gray30", "gray70"),
            anchor="w",
            justify="left",
            wraplength=260,
        )
        self.preview_label.grid(row=4, column=0, sticky="ew", padx=8, pady=(4, 12))

    def _notify(self) -> None:
        self.update_preview()
        if self.on_change:
            self.on_change()

    def roster_last_names(self) -> list[str]:
        return self.roster_panel.roster_last_names()

    def roster_numbers(self) -> list[str]:
        return self.roster_panel.roster_numbers()

    def action_label_values(self) -> list[str]:
        labels = self.action_panel.collect_labels()
        return sorted({v.strip() for v in labels.values() if v.strip()})

    def load_from_profile(self, profile: ClientProfile) -> None:
        self._profile = ClientProfile.from_dict(profile.to_dict())
        self.client_name_entry.delete(0, "end")
        self.client_name_entry.insert(0, self._profile.profile_name)
        self.filename_panel.load_from_profile(self._profile, notify=False)
        self.roster_panel.apply_profile(self._profile)
        self.action_panel.load_labels(self._profile.action_labels)
        self.update_preview()

    def apply_to_profile(self, profile: ClientProfile) -> None:
        profile.profile_name = self.client_name_entry.get().strip() or profile.profile_name
        self.filename_panel.apply_to_profile(profile)
        self.roster_panel.apply_to_profile(profile)
        profile.action_labels = self.action_panel.collect_labels()

    def update_preview(self) -> None:
        draft = ClientProfile.from_dict(self._profile.to_dict())
        self.apply_to_profile(draft)
        self.filename_panel.update_preview(draft)
        preview = draft.preview_filename()
        self.preview_label.configure(
            text=(
                f"Game tag: {draft.build_game_tag() or '(empty)'}\n"
                f"Example: {preview}"
            )
        )

    def collect_snapshot(self, base: ClientProfile) -> ClientProfile:
        draft = ClientProfile.from_dict(base.to_dict())
        self.apply_to_profile(draft)
        return draft
