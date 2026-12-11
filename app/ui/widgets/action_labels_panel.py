from __future__ import annotations

import customtkinter as ctk

from app.core.basketball_catalog import all_basketball_actions


class ActionLabelsPanel(ctk.CTkFrame):
    """Editable client labels for each basketball action from the logging guide."""

    def __init__(self, master: ctk.CTkBaseClass, **kwargs) -> None:
        super().__init__(master, **kwargs)
        self._entries: dict[str, ctk.CTkEntry] = {}

        ctk.CTkLabel(
            self,
            text="Action labels (from basketball logging guide)",
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, columnspan=3, sticky="w", padx=20, pady=(16, 4))

        ctk.CTkLabel(
            self,
            text="Each action is fixed by the guide. Enter client filename abbreviations.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
        ).grid(row=1, column=0, columnspan=3, sticky="w", padx=20, pady=(0, 12))

        row = 2
        for category, key, description in all_basketball_actions():
            ctk.CTkLabel(self, text=key, anchor="w").grid(
                row=row, column=0, sticky="w", padx=12, pady=1
            )
            ctk.CTkLabel(
                self,
                text=f"{category} — {description}",
                anchor="w",
                text_color=("gray40", "gray60"),
                wraplength=140,
                justify="left",
            ).grid(row=row, column=1, sticky="w", padx=4, pady=1)
            entry = ctk.CTkEntry(self, width=100)
            entry.grid(row=row, column=2, sticky="e", padx=(0, 12), pady=1)
            entry.insert(0, key)
            self._entries[key] = entry
            row += 1

        self.grid_columnconfigure(1, weight=1)

    def load_labels(self, labels: dict[str, str]) -> None:
        for key, entry in self._entries.items():
            entry.delete(0, "end")
            entry.insert(0, labels.get(key, key))

    def collect_labels(self) -> dict[str, str]:
        collected: dict[str, str] = {}
        for key, entry in self._entries.items():
            collected[key] = entry.get().strip() or key
        return collected
