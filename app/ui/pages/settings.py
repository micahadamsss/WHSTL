from __future__ import annotations

from collections.abc import Callable
from tkinter import filedialog

import customtkinter as ctk

from app.core.settings_store import AppSettings, save_settings


class SettingsPage(ctk.CTkFrame):
    """API keys and tool paths."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        settings: AppSettings,
        on_settings_saved: Callable[[AppSettings], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.settings = AppSettings(
            gemini_api_key=settings.gemini_api_key,
            gemini_api_key_env=settings.gemini_api_key_env,
            ffmpeg_path=settings.ffmpeg_path,
        )
        self.on_settings_saved = on_settings_saved

        self.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            self,
            text="Settings",
            font=ctk.CTkFont(size=28, weight="bold"),
        ).grid(row=0, column=0, sticky="w", padx=32, pady=(32, 16))

        form = ctk.CTkFrame(self)
        form.grid(row=1, column=0, sticky="new", padx=32, pady=(0, 24))
        form.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(form, text="Gemini API key", anchor="w").grid(
            row=0, column=0, sticky="w", padx=16, pady=12
        )
        self.api_key_entry = ctk.CTkEntry(form, show="•")
        self.api_key_entry.grid(row=0, column=1, sticky="ew", padx=(0, 16), pady=12)
        self.api_key_entry.insert(0, self.settings.gemini_api_key)

        ctk.CTkLabel(form, text="Or use env var", anchor="w").grid(
            row=1, column=0, sticky="w", padx=16, pady=12
        )
        self.env_entry = ctk.CTkEntry(form, placeholder_text="GEMINI_API_KEY")
        self.env_entry.grid(row=1, column=1, sticky="ew", padx=(0, 16), pady=12)
        self.env_entry.insert(0, self.settings.gemini_api_key_env)

        ctk.CTkLabel(form, text="FFmpeg path", anchor="w").grid(
            row=2, column=0, sticky="w", padx=16, pady=12
        )
        ffmpeg_row = ctk.CTkFrame(form, fg_color="transparent")
        ffmpeg_row.grid(row=2, column=1, sticky="ew", padx=(0, 16), pady=12)
        ffmpeg_row.grid_columnconfigure(0, weight=1)
        self.ffmpeg_entry = ctk.CTkEntry(ffmpeg_row)
        self.ffmpeg_entry.grid(row=0, column=0, sticky="ew", padx=(0, 8))
        self.ffmpeg_entry.insert(0, self.settings.ffmpeg_path)
        ctk.CTkButton(
            ffmpeg_row, text="Browse", width=80, command=self._pick_ffmpeg
        ).grid(row=0, column=1)

        ctk.CTkButton(
            form, text="Save settings", width=140, command=self._save
        ).grid(row=3, column=1, sticky="w", padx=(0, 16), pady=16)

        self.status = ctk.CTkLabel(
            self,
            text="Leave API key blank to use the environment variable.",
            font=ctk.CTkFont(size=13),
            text_color=("gray40", "gray60"),
            anchor="w",
        )
        self.status.grid(row=2, column=0, sticky="w", padx=32)

    def _pick_ffmpeg(self) -> None:
        path = filedialog.askopenfilename(title="Choose ffmpeg binary")
        if path:
            self.ffmpeg_entry.delete(0, "end")
            self.ffmpeg_entry.insert(0, path)

    def _save(self) -> None:
        self.settings = AppSettings(
            gemini_api_key=self.api_key_entry.get().strip(),
            gemini_api_key_env=self.env_entry.get().strip() or "GEMINI_API_KEY",
            ffmpeg_path=self.ffmpeg_entry.get().strip(),
        )
        save_settings(self.settings)
        if self.on_settings_saved:
            self.on_settings_saved(self.settings)
        self.status.configure(text="Settings saved.")
