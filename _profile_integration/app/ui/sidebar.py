from collections.abc import Callable

import customtkinter as ctk

from app.ui.theme_tokens import (
    MIN_TOUCH_TARGET,
    MIST,
    MIST_MUTED,
    PILL_SIGNAL_BG,
    SIGNAL,
    ctk_pair,
)
from app.ui.widgets.glass_card import GlassCard

NAV_ITEMS = (
    ("Tagging Dashboard", "process_videos"),
)

_EXPANDED_WIDTH = 196
_COLLAPSED_WIDTH = 52


class Sidebar(GlassCard):
    """Left navigation sidebar; collapses toward the window edge."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_navigate: Callable[[str], None],
        on_layout_change: Callable[[], None] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(master, radius=26, **kwargs)
        self.configure(width=_EXPANDED_WIDTH)
        self.grid_propagate(False)
        self.on_navigate = on_navigate
        self.on_layout_change = on_layout_change
        self.buttons: dict[str, ctk.CTkButton] = {}
        self._collapsed = False

        self._collapsed_rail = ctk.CTkFrame(self, fg_color="transparent")
        self._collapsed_rail.place_forget()

        ctk.CTkButton(
            self._collapsed_rail,
            text="›",
            width=36,
            height=36,
            corner_radius=18,
            font=ctk.CTkFont(size=18, weight="bold"),
            command=self.expand,
        ).pack(pady=(12, 8))
        ctk.CTkLabel(
            self._collapsed_rail,
            text="T",
            font=ctk.CTkFont(size=14, weight="bold"),
            text_color=ctk_pair(MIST),
        ).pack()

        nav = self.surface
        top = ctk.CTkFrame(nav, fg_color="transparent")
        top.pack(fill="x", padx=10, pady=(10, 6))
        ctk.CTkLabel(
            top,
            text="TAGR",
            font=ctk.CTkFont(size=20, weight="normal"),
            text_color=ctk_pair(MIST),
        ).pack(side="left", padx=(4, 0))
        ctk.CTkButton(
            top,
            text="‹",
            width=32,
            height=32,
            corner_radius=16,
            font=ctk.CTkFont(size=16, weight="bold"),
            fg_color=("gray75", "gray28"),
            hover_color=("gray65", "gray34"),
            command=self.collapse,
        ).pack(side="right")

        ctk.CTkLabel(
            nav,
            text="Clip tagging & rename",
            font=ctk.CTkFont(size=11),
            text_color=ctk_pair(MIST_MUTED),
        ).pack(anchor="w", padx=14, pady=(0, 14))

        for label, page_id in NAV_ITEMS:
            button = ctk.CTkButton(
                nav,
                text=label,
                anchor="w",
                height=MIN_TOUCH_TARGET,
                corner_radius=1000,
                fg_color="transparent",
                text_color=ctk_pair(MIST),
                hover_color=ctk_pair(PILL_SIGNAL_BG),
                command=lambda pid=page_id: self._select(pid),
            )
            button.pack(fill="x", padx=10, pady=3)
            self.buttons[page_id] = button

        self._select("process_videos")

    def collapse(self) -> None:
        if self._collapsed:
            return
        self._collapsed = True
        self.configure(width=_COLLAPSED_WIDTH)
        self.surface.grid_remove()
        self._collapsed_rail.place(relx=0.5, rely=0, anchor="n")
        if self.on_layout_change:
            self.on_layout_change()

    def expand(self) -> None:
        if not self._collapsed:
            return
        self._collapsed = False
        self.configure(width=_EXPANDED_WIDTH)
        self._collapsed_rail.place_forget()
        self.surface.grid(row=0, column=0, sticky="nsew")
        self._paint_surface()
        if self.on_layout_change:
            self.on_layout_change()

    @property
    def is_collapsed(self) -> bool:
        return self._collapsed

    def _select(self, page_id: str) -> None:
        for pid, button in self.buttons.items():
            if pid == page_id:
                button.configure(
                    fg_color=ctk_pair(PILL_SIGNAL_BG),
                    border_width=1,
                    border_color=ctk_pair(SIGNAL),
                )
            else:
                button.configure(
                    fg_color="transparent",
                    border_width=0,
                )

        self.on_navigate(page_id)