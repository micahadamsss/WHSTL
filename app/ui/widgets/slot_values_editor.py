from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk


class SlotValuesEditor(ctk.CTkFrame):
    """Editable list of tag button values plus optional hotkeys."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        title: str = "",
        on_change: Callable[[], None] | None = None,
        show_hotkeys: bool = True,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.on_change = on_change
        self.show_hotkeys = show_hotkeys
        self._rows: list[tuple[ctk.CTkEntry, ctk.CTkEntry | None, ctk.CTkButton]] = []
        self.grid_columnconfigure(0, weight=1)

        head = ctk.CTkFrame(self, fg_color="transparent")
        head.grid(row=0, column=0, sticky="ew", pady=(0, 4))
        head.grid_columnconfigure(0, weight=1)
        if title:
            ctk.CTkLabel(
                head, text=title, font=ctk.CTkFont(size=13, weight="bold"), anchor="w"
            ).grid(row=0, column=0, sticky="w")
        ctk.CTkButton(head, text="Add", width=64, command=self.add_row).grid(
            row=0, column=1, sticky="e"
        )

        labels = ctk.CTkFrame(self, fg_color="transparent")
        labels.grid(row=1, column=0, sticky="ew")
        labels.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(labels, text="Value", anchor="w", font=ctk.CTkFont(size=11)).grid(
            row=0, column=0, sticky="w"
        )
        if show_hotkeys:
            ctk.CTkLabel(
                labels, text="Hotkey", anchor="w", font=ctk.CTkFont(size=11), width=64
            ).grid(row=0, column=1, sticky="w", padx=(8, 0))

        self.list_frame = ctk.CTkFrame(self, fg_color="transparent")
        self.list_frame.grid(row=2, column=0, sticky="ew")
        self.list_frame.grid_columnconfigure(0, weight=1)

    def _notify(self) -> None:
        if self.on_change:
            self.on_change()

    def add_row(self, value: str = "", hotkey: str = "", notify: bool = True) -> None:
        index = len(self._rows)
        value_entry = ctk.CTkEntry(self.list_frame, placeholder_text="Tag value")
        value_entry.grid(row=index, column=0, sticky="ew", pady=2)
        value_entry.insert(0, value)
        value_entry.bind("<KeyRelease>", lambda _e: self._notify())

        hotkey_entry: ctk.CTkEntry | None = None
        col = 1
        if self.show_hotkeys:
            hotkey_entry = ctk.CTkEntry(self.list_frame, width=72, placeholder_text="key")
            hotkey_entry.grid(row=index, column=1, padx=(8, 4), pady=2)
            hotkey_entry.insert(0, hotkey)
            hotkey_entry.bind("<KeyRelease>", lambda _e: self._notify())
            col = 2

        remove_btn = ctk.CTkButton(
            self.list_frame,
            text="×",
            width=32,
            height=28,
            fg_color=("gray75", "gray30"),
        )

        def _remove_this_row() -> None:
            self._remove_row(value_entry, hotkey_entry, remove_btn)

        remove_btn.configure(command=_remove_this_row)
        remove_btn.grid(row=index, column=col, pady=2)

        self._rows.append((value_entry, hotkey_entry, remove_btn))
        if notify:
            self._notify()

    def _remove_row(
        self,
        value_entry: ctk.CTkEntry,
        hotkey_entry: ctk.CTkEntry | None,
        remove_btn: ctk.CTkButton,
    ) -> None:
        self._rows = [
            row for row in self._rows if row[0] is not value_entry
        ]
        value_entry.destroy()
        if hotkey_entry:
            hotkey_entry.destroy()
        remove_btn.destroy()
        self._relayout()
        self._notify()

    def _relayout(self) -> None:
        col_remove = 2 if self.show_hotkeys else 1
        for index, (value_entry, hotkey_entry, remove_btn) in enumerate(self._rows):
            value_entry.grid(row=index, column=0, sticky="ew", pady=2)
            if hotkey_entry:
                hotkey_entry.grid(row=index, column=1, padx=(8, 4), pady=2)
            remove_btn.grid(row=index, column=col_remove, pady=2)

    def clear(self) -> None:
        for value_entry, hotkey_entry, remove_btn in self._rows:
            value_entry.destroy()
            if hotkey_entry:
                hotkey_entry.destroy()
            remove_btn.destroy()
        self._rows.clear()

    def load_values(
        self,
        values: list[str],
        hotkeys: dict[str, str] | None = None,
        *,
        notify: bool = False,
    ) -> None:
        self.clear()
        hotkeys = hotkeys or {}
        for value in values:
            hk = ""
            for key, target in hotkeys.items():
                if target.endswith(f":{value}"):
                    hk = key
                    break
            self.add_row(value, hk, notify=False)
        if notify:
            self._notify()

    def collect_values(self) -> list[str]:
        values: list[str] = []
        for value_entry, _hk, _btn in self._rows:
            text = value_entry.get().strip()
            if text:
                values.append(text)
        return values

    def collect_hotkeys(self, slot_prefix: str) -> dict[str, str]:
        """slot_prefix e.g. 'period' or 'misc' with misc_group name in misc mode."""
        out: dict[str, str] = {}
        for value_entry, hotkey_entry, _btn in self._rows:
            value = value_entry.get().strip()
            if not value or not hotkey_entry:
                continue
            key = hotkey_entry.get().strip().lower()
            if not key:
                continue
            if slot_prefix.startswith("misc:"):
                group = slot_prefix.split(":", 1)[1]
                out[key] = f"misc:{group}:{value}"
            else:
                out[key] = f"{slot_prefix}:{value}"
        return out
