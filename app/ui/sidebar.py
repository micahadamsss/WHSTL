from collections.abc import Callable

import customtkinter as ctk

NAV_ITEMS = (
    ("Home", "home"),
    ("Tagging Dashboard", "process_videos"),
    ("Settings", "settings"),
)


class Sidebar(ctk.CTkFrame):
    """Left navigation sidebar."""

    def __init__(
        self,
        master: ctk.CTkBaseClass,
        on_navigate: Callable[[str], None],
        **kwargs,
    ) -> None:
        super().__init__(master, width=220, corner_radius=0, **kwargs)
        self.grid_propagate(False)
        self.on_navigate = on_navigate
        self.buttons: dict[str, ctk.CTkButton] = {}

        brand = ctk.CTkLabel(
            self,
            text="WHSTL",
            font=ctk.CTkFont(size=22, weight="bold"),
        )
        brand.pack(anchor="w", padx=24, pady=(28, 4))

        tagline = ctk.CTkLabel(
            self,
            text="Sports Video Relabeler",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
        )
        tagline.pack(anchor="w", padx=24, pady=(0, 32))

        for label, page_id in NAV_ITEMS:
            button = ctk.CTkButton(
                self,
                text=label,
                anchor="w",
                height=40,
                fg_color="transparent",
                text_color=("gray10", "gray90"),
                hover_color=("gray85", "gray25"),
                command=lambda pid=page_id: self._select(pid),
            )
            button.pack(fill="x", padx=16, pady=4)
            self.buttons[page_id] = button

        self._select("home")

    def _select(self, page_id: str) -> None:
        for pid, button in self.buttons.items():
            if pid == page_id:
                button.configure(fg_color=("gray75", "gray25"))
            else:
                button.configure(fg_color="transparent")

        self.on_navigate(page_id)
