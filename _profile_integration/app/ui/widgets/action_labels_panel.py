from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk
from tkinter import simpledialog

from app.core.basketball_catalog import DEFAULT_ACTION_KEYS


class ActionLabelsPanel(ctk.CTkFrame):
    """Action layers — canonical keys with client filename labels; add more as needed."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_change: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self._rows_frame = ctk.CTkFrame(self, fg_color="transparent")
        self._rows_frame.grid(row=2, column=0, columnspan=3, sticky="ew", padx=8)
        self._rows_frame.grid_columnconfigure(1, weight=1)
        self._label_entries: dict[str, ctk.CTkEntry] = {}
        self._remove_buttons: dict[str, ctk.CTkButton] = {}

        ctk.CTkLabel(
            self,
            text="Action layers",
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, columnspan=3, sticky="w", padx=12, pady=(12, 4))

        ctk.CTkLabel(
            self,
            text="Each row is one action button on the dashboard. Filename text is what you type on the right.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
            wraplength=520,
        ).grid(row=1, column=0, columnspan=3, sticky="w", padx=12, pady=(0, 10))

        btn_row = ctk.CTkFrame(self, fg_color="transparent")
        btn_row.grid(row=3, column=0, columnspan=3, sticky="w", padx=12, pady=(8, 4))
        ctk.CTkButton(
            btn_row,
            text="Add action…",
            width=120,
            fg_color=("gray80", "gray30"),
            command=self._prompt_add_action,
        ).pack(side="left")

        self.grid_columnconfigure(1, weight=1)

    def _notify(self) -> None:
        if self.on_change:
            self.on_change()

    def _clear_rows(self) -> None:
        for child in self._rows_frame.winfo_children():
            child.destroy()
        self._label_entries.clear()
        self._remove_buttons.clear()

    def _is_removable(self, key: str) -> bool:
        return bool(key.strip())

    def _add_row(self, key: str, label: str, *, row: int) -> None:
        canonical = key.strip().upper()
        if not canonical or canonical in self._label_entries:
            return

        ctk.CTkLabel(
            self._rows_frame,
            text=canonical,
            anchor="w",
            font=ctk.CTkFont(size=13, weight="bold"),
        ).grid(row=row, column=0, sticky="w", padx=(4, 8), pady=4)

        entry = ctk.CTkEntry(self._rows_frame)
        entry.grid(row=row, column=1, sticky="ew", padx=4, pady=4)
        entry.insert(0, label or canonical)
        entry.bind("<KeyRelease>", lambda _e: self._notify())
        self._label_entries[canonical] = entry

        remove = ctk.CTkButton(
            self._rows_frame,
            text="Remove",
            width=72,
            height=28,
            fg_color=("gray75", "gray32"),
            command=lambda k=canonical: self._remove_action(k),
        )
        remove.grid(row=row, column=2, sticky="e", padx=4, pady=4)
        self._remove_buttons[canonical] = remove

    def _remove_action(self, key: str) -> None:
        if not self._is_removable(key):
            return
        self.load_labels({k: v for k, v in self.collect_labels().items() if k != key})
        self._notify()

    def _prompt_add_action(self) -> None:
        root = self.winfo_toplevel()
        key = simpledialog.askstring(
            "Add action",
            "Action key (e.g. AST):",
            parent=root,
        )
        if not (key or "").strip():
            return
        canonical = key.strip().upper()
        labels = self.collect_labels()
        if canonical in labels:
            return
        labels[canonical] = canonical
        self.load_labels(labels)
        self._notify()

    def load_labels(self, labels: dict[str, str]) -> None:
        self._clear_rows()
        ordered = list(DEFAULT_ACTION_KEYS)
        for key in sorted(labels.keys()):
            if key not in ordered:
                ordered.append(key)
        row = 0
        for key in ordered:
            self._add_row(key, labels.get(key, key), row=row)
            row += 1

    def collect_labels(self) -> dict[str, str]:
        collected: dict[str, str] = {}
        for key, entry in self._label_entries.items():
            collected[key] = entry.get().strip() or key
        return collected