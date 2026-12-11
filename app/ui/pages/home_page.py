from __future__ import annotations

from collections.abc import Callable

import customtkinter as ctk


class HomePage(ctk.CTkFrame):
    """Simple launcher for tagging workflow."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_open_tagging: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.on_open_tagging = on_open_tagging
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(0, weight=1)

        card = ctk.CTkFrame(self, width=480, corner_radius=16)
        card.place(relx=0.5, rely=0.45, anchor="center")
        card.grid_propagate(False)

        ctk.CTkLabel(
            card,
            text="WHSTL",
            font=ctk.CTkFont(size=40, weight="bold"),
        ).pack(pady=(48, 8))
        ctk.CTkLabel(
            card,
            text="Sports video clip tagging & rename",
            font=ctk.CTkFont(size=15),
            text_color=("gray40", "gray60"),
        ).pack(pady=(0, 32))

        ctk.CTkButton(
            card,
            text="Open Tagging Dashboard",
            width=260,
            height=44,
            font=ctk.CTkFont(size=16, weight="bold"),
            command=self._open_tagging,
        ).pack(pady=(0, 48))

    def _open_tagging(self) -> None:
        if self.on_open_tagging:
            self.on_open_tagging()
