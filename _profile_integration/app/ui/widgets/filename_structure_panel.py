from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk

from app.core.client_profile import DEFAULT_NAMING_TEMPLATE, NAMING_TOKENS, ClientProfile
from app.core.filename_structure import NAMING_SLOT_KEYS, default_naming_slots
from app.core.game_tag import GameTagPart, build_game_tag_from_parts, default_game_tag_parts


SLOT_LABELS = {
    "period": "Period",
    "number": "Number",
    "last_name": "Last Name",
    "action": "Action",
    "shot_ranking": "Shot Ranking",
}


class FilenameStructurePanel(ctk.CTkFrame):
    """Template plus editable value lists for each filename token."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_change: Callable[[], None] | None = None,
        get_roster_names: Callable[[], list[str]] | None = None,
        get_roster_numbers: Callable[[], list[str]] | None = None,
        get_action_labels: Callable[[], list[str]] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, **kwargs)
        self.on_change = on_change
        self._get_roster_names = get_roster_names
        self._get_roster_numbers = get_roster_numbers
        self._get_action_labels = get_action_labels
        self._slot_rows: dict[str, list[tuple[ctk.CTkEntry, ctk.CTkButton]]] = {
            key: [] for key in NAMING_SLOT_KEYS
        }

        self.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            self,
            text="Filename structure",
            font=ctk.CTkFont(size=18, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=20, pady=(16, 4))

        ctk.CTkLabel(
            self,
            text="Game tag, pattern, and button values for each token on the Tag clips tab.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
        ).grid(row=1, column=0, sticky="ew", padx=20, pady=(0, 10))

        game_tag_block = ctk.CTkFrame(self)
        game_tag_block.grid(row=2, column=0, sticky="ew", padx=12, pady=(0, 8))
        game_tag_block.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            game_tag_block,
            text="Game tag",
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=12, pady=(8, 4))
        ctk.CTkLabel(
            game_tag_block,
            text="Example: 2627MBBvsMSU_",
            font=ctk.CTkFont(size=12),
            text_color=("gray30", "gray70"),
            anchor="w",
        ).grid(row=1, column=0, sticky="w", padx=12, pady=(0, 4))
        self.game_tag_entry = ctk.CTkEntry(game_tag_block, placeholder_text="2627MBBvsMSU")
        self.game_tag_entry.grid(row=2, column=0, sticky="ew", padx=12, pady=(0, 12))
        self.game_tag_entry.bind("<KeyRelease>", lambda _e: self._notify())

        ctk.CTkLabel(self, text="Pattern", anchor="w").grid(
            row=3, column=0, sticky="w", padx=20, pady=(0, 4)
        )
        self.template_entry = ctk.CTkEntry(self)
        self.template_entry.grid(row=4, column=0, sticky="ew", padx=20, pady=(0, 8))
        self.template_entry.bind("<KeyRelease>", lambda _e: self._notify())

        tokens_row = ctk.CTkFrame(self, fg_color="transparent")
        tokens_row.grid(row=5, column=0, sticky="w", padx=20, pady=(0, 12))
        ctk.CTkLabel(tokens_row, text="Insert:", text_color=("gray40", "gray60")).pack(
            side="left", padx=(0, 8)
        )
        for token, _tip in NAMING_TOKENS:
            ctk.CTkButton(
                tokens_row,
                text=token,
                width=100,
                height=28,
                fg_color=("gray80", "gray30"),
                hover_color=("gray70", "gray40"),
                text_color=("gray10", "gray90"),
                command=lambda t=token: self._insert_token(t),
            ).pack(side="left", padx=3)

        ctk.CTkLabel(
            self,
            text="Token values (add options for Period, Number, Last Name, Action, Shot Ranking)",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
        ).grid(row=6, column=0, sticky="w", padx=20, pady=(0, 6))

        self.slots_frame = ctk.CTkFrame(self, fg_color="transparent")
        self.slots_frame.grid(row=7, column=0, sticky="ew", padx=8, pady=(0, 8))
        self.slots_frame.grid_columnconfigure(0, weight=1)

        row = 0
        for slot_key in NAMING_SLOT_KEYS:
            row = self._build_slot_section(row, slot_key)

        self.preview_label = ctk.CTkLabel(
            self,
            text="",
            font=ctk.CTkFont(size=13),
            text_color=("gray30", "gray70"),
            anchor="w",
        )
        self.preview_label.grid(row=8, column=0, sticky="w", padx=20, pady=(8, 16))

        self.load_from_profile(ClientProfile(), notify=False)

    def _build_slot_section(self, row: int, slot_key: str) -> int:
        block = ctk.CTkFrame(self.slots_frame)
        block.grid(row=row, column=0, sticky="ew", pady=(0, 8))
        block.grid_columnconfigure(0, weight=1)

        header = ctk.CTkFrame(block, fg_color="transparent")
        header.grid(row=0, column=0, sticky="ew", padx=8, pady=(8, 4))
        header.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            header,
            text=SLOT_LABELS.get(slot_key, slot_key),
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w")

        ctk.CTkButton(header, text="Add", width=64, command=lambda k=slot_key: self._add_slot_row(k)).grid(
            row=0, column=1, padx=(4, 0)
        )

        if slot_key == "number" and self._get_roster_numbers:
            ctk.CTkButton(
                header,
                text="From rosters",
                width=100,
                fg_color=("gray75", "gray30"),
                hover_color=("gray65", "gray40"),
                text_color=("gray10", "gray90"),
                command=self._import_roster_numbers,
            ).grid(row=0, column=2, padx=(4, 0))

        if slot_key == "last_name" and self._get_roster_names:
            ctk.CTkButton(
                header,
                text="From rosters",
                width=100,
                fg_color=("gray75", "gray30"),
                hover_color=("gray65", "gray40"),
                text_color=("gray10", "gray90"),
                command=self._import_roster_names,
            ).grid(row=0, column=2, padx=(4, 0))

        if slot_key == "action" and self._get_action_labels:
            ctk.CTkButton(
                header,
                text="From actions",
                width=100,
                fg_color=("gray75", "gray30"),
                hover_color=("gray65", "gray40"),
                text_color=("gray10", "gray90"),
                command=self._import_action_labels,
            ).grid(row=0, column=3, padx=(4, 0))

        list_frame = ctk.CTkFrame(block, fg_color="transparent")
        list_frame.grid(row=1, column=0, sticky="ew", padx=8, pady=(0, 8))
        list_frame.grid_columnconfigure(0, weight=1)
        list_frame._slot_key = slot_key  # type: ignore[attr-defined]
        setattr(self, f"_{slot_key}_list_frame", list_frame)

        return row + 1

    def _list_frame(self, slot_key: str) -> ctk.CTkFrame:
        return getattr(self, f"_{slot_key}_list_frame")

    def _add_slot_row(self, slot_key: str, value: str = "", notify: bool = True) -> None:
        list_frame = self._list_frame(slot_key)
        row_index = len(self._slot_rows[slot_key])
        entry = ctk.CTkEntry(list_frame, placeholder_text="Value")
        entry.grid(row=row_index, column=0, sticky="ew", padx=(0, 8), pady=3)
        if value:
            entry.insert(0, value)
        entry.bind("<KeyRelease>", lambda _e: self._notify())

        remove_btn = ctk.CTkButton(
            list_frame,
            text="Remove",
            width=72,
            height=28,
            fg_color=("gray75", "gray30"),
            hover_color=("gray65", "gray40"),
            text_color=("gray10", "gray90"),
        )
        remove_btn.grid(row=row_index, column=1, pady=3)
        remove_btn.configure(command=lambda e=entry, b=remove_btn, k=slot_key: self._remove_slot_row(k, e, b))

        self._slot_rows[slot_key].append((entry, remove_btn))
        if notify:
            self._notify()

    def _remove_slot_row(
        self, slot_key: str, entry: ctk.CTkEntry, remove_btn: ctk.CTkButton
    ) -> None:
        self._slot_rows[slot_key] = [
            row for row in self._slot_rows[slot_key] if row[0] is not entry
        ]
        entry.destroy()
        remove_btn.destroy()
        self._relayout_slot_rows(slot_key)
        self._notify()

    def _relayout_slot_rows(self, slot_key: str) -> None:
        list_frame = self._list_frame(slot_key)
        for index, (entry, remove_btn) in enumerate(self._slot_rows[slot_key]):
            entry.grid(row=index, column=0, sticky="ew", padx=(0, 8), pady=3)
            remove_btn.grid(row=index, column=1, pady=3)

    def _clear_slot(self, slot_key: str) -> None:
        for entry, remove_btn in self._slot_rows[slot_key]:
            entry.destroy()
            remove_btn.destroy()
        self._slot_rows[slot_key].clear()

    def _load_slot_values(self, slot_key: str, values: list[str], notify: bool) -> None:
        self._clear_slot(slot_key)
        for value in values:
            self._add_slot_row(slot_key, value, notify=False)
        if notify:
            self._notify()

    def load_from_profile(self, profile: ClientProfile, notify: bool = True) -> None:
        self.template_entry.delete(0, "end")
        self.template_entry.insert(
            0, profile.naming_template or DEFAULT_NAMING_TEMPLATE
        )

        tag = profile.build_game_tag()
        self.game_tag_entry.delete(0, "end")
        if tag:
            self.game_tag_entry.insert(0, tag)

        slots = profile.naming_slots or default_naming_slots()
        for slot_key in NAMING_SLOT_KEYS:
            self._load_slot_values(slot_key, slots.get(slot_key, []), notify=False)

        self._notify(notify=notify)

    def collect_game_tag_parts(self) -> list[GameTagPart]:
        value = self.game_tag_entry.get().strip()
        if not value:
            return default_game_tag_parts()
        return [GameTagPart(label="Game tag", value=value)]

    def collect_naming_slots(self) -> dict[str, list[str]]:
        result: dict[str, list[str]] = {}
        for slot_key in NAMING_SLOT_KEYS:
            values: list[str] = []
            for entry, _btn in self._slot_rows[slot_key]:
                text = entry.get().strip()
                if text and text not in values:
                    values.append(text)
            result[slot_key] = values
        return result

    def collect_template(self) -> str:
        return self.template_entry.get().strip()

    def apply_to_profile(self, profile: ClientProfile) -> None:
        profile.naming_template = self.collect_template() or DEFAULT_NAMING_TEMPLATE
        profile.naming_slots = self.collect_naming_slots()
        profile.game_tag_parts = self.collect_game_tag_parts()
        profile.game_tag = profile.build_game_tag()

    def update_preview(self, profile: ClientProfile) -> None:
        draft = ClientProfile.from_dict(profile.to_dict())
        self.apply_to_profile(draft)
        self.preview_label.configure(
            text=f"Preview filename: {draft.preview_filename()}"
        )

    def _insert_token(self, token: str) -> None:
        self.template_entry.insert("insert", token)
        self._notify()

    def _import_roster_numbers(self) -> None:
        if not self._get_roster_numbers:
            return
        existing = {e.get().strip() for e, _ in self._slot_rows["number"]}
        for number in self._get_roster_numbers():
            cleaned = number.strip()
            if not cleaned or cleaned in existing:
                continue
            self._add_slot_row("number", cleaned, notify=False)
            existing.add(cleaned)
        self._notify()

    def _import_roster_names(self) -> None:
        if not self._get_roster_names:
            return
        existing = {e.get().strip().upper() for e, _ in self._slot_rows["last_name"]}
        for name in self._get_roster_names():
            cleaned = name.strip()
            if not cleaned:
                continue
            if cleaned.upper() in existing:
                continue
            self._add_slot_row("last_name", cleaned, notify=False)
            existing.add(cleaned.upper())
        self._notify()

    def _import_action_labels(self) -> None:
        if not self._get_action_labels:
            return
        existing = {e.get().strip().upper() for e, _ in self._slot_rows["action"]}
        for label in self._get_action_labels():
            cleaned = label.strip()
            if not cleaned:
                continue
            if cleaned.upper() in existing:
                continue
            self._add_slot_row("action", cleaned, notify=False)
            existing.add(cleaned.upper())
        self._notify()

    def _notify(self, notify: bool = True) -> None:
        if notify and self.on_change:
            self.on_change()
