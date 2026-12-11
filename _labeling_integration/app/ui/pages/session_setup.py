from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from tkinter import filedialog

import customtkinter as ctk

from app.core.session import DEFAULT_NAMING_TEMPLATE, NAMING_TOKENS, SessionConfig
from app.core.session_extensions import NORTHWESTERN_NAMING_TEMPLATE
from app.core.session_store import save_session
from app.services.labeling_guide import (
    DEFAULT_NORTHWESTERN_PDF,
    LabelingGuideError,
    extract_pdf_text,
    resolve_guide_path,
)
from app.ui.widgets.team_panel import TeamPanel


class SessionSetupPage(ctk.CTkFrame):
    """Configure home/away teams, rosters, and naming templates."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        session: SessionConfig,
        on_session_saved: Callable[[SessionConfig], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.session = session
        self.on_session_saved = on_session_saved

        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(2, weight=1)

        header = ctk.CTkFrame(self, fg_color="transparent")
        header.grid(row=0, column=0, sticky="ew", padx=32, pady=(32, 0))
        header.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            header,
            text="Session Setup",
            font=ctk.CTkFont(size=28, weight="bold"),
        ).grid(row=0, column=0, sticky="w")

        ctk.CTkButton(
            header,
            text="Save Session",
            width=120,
            command=self._save_session,
        ).grid(row=0, column=1, sticky="e")

        ctk.CTkLabel(
            self,
            text="Configure teams, Northwestern game tag, labeling guide, and file naming.",
            font=ctk.CTkFont(size=14),
            text_color=("gray40", "gray60"),
        ).grid(row=1, column=0, sticky="w", padx=32, pady=(8, 8))

        scroll = ctk.CTkScrollableFrame(self, fg_color="transparent")
        scroll.grid(row=2, column=0, sticky="nsew", padx=24, pady=(0, 24))
        scroll.grid_columnconfigure(0, weight=1)
        scroll.grid_columnconfigure(1, weight=1)

        self.home_panel = TeamPanel(
            scroll,
            title="Home Team",
            team=self.session.home,
            on_change=self._update_preview,
        )
        self.home_panel.grid(row=0, column=0, sticky="nsew", padx=(8, 8), pady=(0, 16))

        self.away_panel = TeamPanel(
            scroll,
            title="Away Team",
            team=self.session.away,
            on_change=self._update_preview,
        )
        self.away_panel.grid(row=0, column=1, sticky="nsew", padx=(8, 8), pady=(0, 16))

        game_frame = ctk.CTkFrame(scroll)
        game_frame.grid(row=1, column=0, columnspan=2, sticky="ew", padx=8, pady=(0, 8))
        game_frame.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            game_frame,
            text="Game Tag",
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, columnspan=2, sticky="w", padx=20, pady=(20, 8))

        ctk.CTkLabel(
            game_frame,
            text="Northwestern game identifier (e.g. 2627MBBvsUSC).",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
        ).grid(row=1, column=0, columnspan=2, sticky="w", padx=20, pady=(0, 8))

        ctk.CTkLabel(game_frame, text="Game tag", anchor="w").grid(
            row=2, column=0, sticky="w", padx=20, pady=(0, 12)
        )
        self.game_tag_entry = ctk.CTkEntry(
            game_frame,
            placeholder_text="2627MBBvsUSC",
        )
        self.game_tag_entry.grid(row=2, column=1, sticky="ew", padx=(0, 20), pady=(0, 12))
        self.game_tag_entry.insert(0, getattr(self.session, "game_tag", ""))
        self.game_tag_entry.bind("<KeyRelease>", lambda _event: self._update_preview())

        guide_frame = ctk.CTkFrame(scroll)
        guide_frame.grid(row=2, column=0, columnspan=2, sticky="ew", padx=8, pady=(0, 8))
        guide_frame.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            guide_frame,
            text="Labeling Guide (PDF)",
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, columnspan=3, sticky="w", padx=20, pady=(20, 8))

        ctk.CTkLabel(
            guide_frame,
            text="Northwestern Basketball Video Footage Logging reference for Gemini.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
        ).grid(row=1, column=0, columnspan=3, sticky="w", padx=20, pady=(0, 8))

        ctk.CTkLabel(guide_frame, text="PDF path", anchor="w").grid(
            row=2, column=0, sticky="w", padx=20, pady=(0, 8)
        )
        default_path = (
            getattr(self.session, "labeling_guide_path", "") or DEFAULT_NORTHWESTERN_PDF
        )
        self.guide_path_entry = ctk.CTkEntry(guide_frame)
        self.guide_path_entry.grid(
            row=2, column=1, sticky="ew", padx=(0, 8), pady=(0, 8)
        )
        self.guide_path_entry.insert(0, default_path)

        ctk.CTkButton(
            guide_frame,
            text="Browse",
            width=90,
            command=self._browse_guide_pdf,
        ).grid(row=2, column=2, padx=(0, 20), pady=(0, 8))

        ctk.CTkButton(
            guide_frame,
            text="Load PDF",
            width=120,
            command=self._load_guide_pdf,
        ).grid(row=3, column=1, sticky="w", padx=(0, 20), pady=(0, 8))

        self.guide_status_label = ctk.CTkLabel(
            guide_frame,
            text=self._guide_status_text(),
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
            justify="left",
        )
        self.guide_status_label.grid(
            row=4, column=0, columnspan=3, sticky="w", padx=20, pady=(0, 20)
        )

        template_frame = ctk.CTkFrame(scroll)
        template_frame.grid(row=3, column=0, columnspan=2, sticky="ew", padx=8, pady=(0, 8))
        template_frame.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            template_frame,
            text="File Naming Template",
            font=ctk.CTkFont(size=18, weight="bold"),
        ).grid(row=0, column=0, sticky="w", padx=20, pady=(20, 8))

        ctk.CTkLabel(
            template_frame,
            text="Example: [GameTag]_[Period]_[Number] [Player]_[Action].mp4",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
        ).grid(row=1, column=0, sticky="w", padx=20, pady=(0, 12))

        self.template_entry = ctk.CTkEntry(template_frame)
        self.template_entry.grid(row=2, column=0, sticky="ew", padx=20, pady=(0, 8))
        self.template_entry.insert(0, self.session.naming_template)
        self.template_entry.bind("<KeyRelease>", lambda _event: self._update_preview())

        tokens_row = ctk.CTkFrame(template_frame, fg_color="transparent")
        tokens_row.grid(row=3, column=0, sticky="w", padx=20, pady=(0, 8))

        ctk.CTkLabel(tokens_row, text="Insert:", text_color=("gray40", "gray60")).pack(
            side="left", padx=(0, 8)
        )
        for token, _tooltip in NAMING_TOKENS:
            ctk.CTkButton(
                tokens_row,
                text=token,
                width=90,
                height=28,
                fg_color=("gray80", "gray30"),
                hover_color=("gray70", "gray40"),
                text_color=("gray10", "gray90"),
                command=lambda t=token: self._insert_token(t),
            ).pack(side="left", padx=4)

        self.preview_label = ctk.CTkLabel(
            template_frame,
            text="",
            font=ctk.CTkFont(size=13),
            text_color=("gray30", "gray70"),
            anchor="w",
        )
        self.preview_label.grid(row=4, column=0, sticky="w", padx=20, pady=(4, 20))

        self.status_label = ctk.CTkLabel(
            scroll,
            text="",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
        )
        self.status_label.grid(row=4, column=0, columnspan=2, sticky="w", padx=8, pady=(0, 8))

        self._update_preview()

    def _guide_status_text(self) -> str:
        cached = getattr(self.session, "labeling_guide_text", "")
        if cached.strip():
            chars = len(cached.strip())
            return f"Guide text loaded ({chars:,} characters cached for vision prompts)."
        resolved = resolve_guide_path(self.guide_path_entry.get().strip() if hasattr(self, "guide_path_entry") else "")
        if resolved:
            return f"PDF found: {resolved.name} — click Load PDF to extract text."
        return "No PDF found yet. Browse to your Northwestern labeling PDF."

    def _browse_guide_pdf(self) -> None:
        path = filedialog.askopenfilename(
            title="Select Northwestern labeling guide PDF",
            filetypes=[("PDF files", "*.pdf"), ("All files", "*.*")],
        )
        if path:
            self.guide_path_entry.delete(0, "end")
            self.guide_path_entry.insert(0, path)
            self.guide_status_label.configure(text=self._guide_status_text())

    def _load_guide_pdf(self) -> None:
        path_text = self.guide_path_entry.get().strip()
        resolved = resolve_guide_path(path_text)
        if not resolved:
            self.guide_status_label.configure(
                text="Could not find PDF. Check the path or browse to the file.",
                text_color=("#e74c3c", "#c0392b"),
            )
            return

        try:
            text = extract_pdf_text(resolved)
        except LabelingGuideError as exc:
            self.guide_status_label.configure(
                text=str(exc),
                text_color=("#e74c3c", "#c0392b"),
            )
            return

        self.session.labeling_guide_text = text
        self.session.labeling_guide_path = str(resolved)
        self.guide_status_label.configure(
            text=f"Loaded {resolved.name} ({len(text):,} characters).",
            text_color=("#2ecc71", "#27ae60"),
        )

    def _insert_token(self, token: str) -> None:
        entry = self.template_entry
        if entry.selection_present():
            start = entry.index("sel.first")
            entry.delete("sel.first", "sel.last")
        else:
            start = entry.index("insert")
        entry.insert(start, token)
        self._update_preview()

    def _update_preview(self) -> None:
        self.session.game_tag = self.game_tag_entry.get().strip()
        template = self.template_entry.get().strip()
        preview = self.session.preview_filename(template)
        home = self.session.home.name or "Eagles"
        away = self.session.away.name or "Hawks"
        self.preview_label.configure(
            text=f"Preview: {preview}  ·  {home} vs {away}"
        )

    def _save_session(self) -> None:
        self.session.game_tag = self.game_tag_entry.get().strip()
        self.session.labeling_guide_path = self.guide_path_entry.get().strip()
        self.session.naming_template = self.template_entry.get().strip()
        if not self.session.naming_template:
            self.session.naming_template = NORTHWESTERN_NAMING_TEMPLATE

        save_session(self.session)

        if self.on_session_saved:
            self.on_session_saved(self.session)

        self.status_label.configure(
            text="Session saved. Game tag, guide, and naming will be used when processing.",
            text_color=("#2ecc71", "#27ae60"),
        )
        self.after(4000, lambda: self.status_label.configure(text=""))
