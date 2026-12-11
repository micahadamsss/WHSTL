from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.profile_store import save_profile, set_active_profile_id
from app.ui.widgets.filename_structure_panel import FilenameStructurePanel


class StructureEditorDialog(ctk.CTkToplevel):
    """Edit filename structure without leaving Process Videos."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        profile: ClientProfile,
        on_saved: Callable[[ClientProfile], None] | None = None,
        get_roster_names: Callable[[], list[str]] | None = None,
        get_roster_numbers: Callable[[], list[str]] | None = None,
        get_action_labels: Callable[[], list[str]] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.title("Filename structure")
        self.geometry("760x680")
        self.minsize(640, 520)
        self._on_saved = on_saved
        self.profile = ClientProfile.from_dict(profile.to_dict())

        self.transient(master.winfo_toplevel())
        self.grab_set()

        wrapper = ctk.CTkScrollableFrame(self)
        wrapper.pack(fill="both", expand=True, padx=12, pady=12)
        wrapper.grid_columnconfigure(0, weight=1)

        self.panel = FilenameStructurePanel(
            wrapper,
            on_change=self._refresh_preview,
            get_roster_names=get_roster_names,
            get_roster_numbers=get_roster_numbers,
            get_action_labels=get_action_labels,
        )
        self.panel.grid(row=0, column=0, sticky="ew")
        self.panel.load_from_profile(self.profile, notify=False)
        self._refresh_preview()

        footer = ctk.CTkFrame(self, fg_color="transparent")
        footer.pack(fill="x", padx=16, pady=(0, 16))
        ctk.CTkButton(
            footer, text="Cancel", width=90, command=self.destroy
        ).pack(side="right", padx=(8, 0))
        ctk.CTkButton(
            footer, text="Save", width=90, command=self._save
        ).pack(side="right")

    def _refresh_preview(self) -> None:
        draft = ClientProfile.from_dict(self.profile.to_dict())
        self.panel.apply_to_profile(draft)
        self.panel.update_preview(draft)

    def _save(self) -> None:
        self.panel.apply_to_profile(self.profile)
        save_profile(self.profile)
        set_active_profile_id(self.profile.id)
        if self._on_saved:
            self._on_saved(self.profile)
        self.destroy()
