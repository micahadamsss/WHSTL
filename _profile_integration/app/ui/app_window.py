import sys
from pathlib import Path

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.profile_store import load_active_profile
from app.core.settings_store import AppSettings, load_settings
from app.ui.pages.process_videos import ProcessVideosPage, TaggingDashboardPage
from app.ui.scroll_bind import install_global_trackpad_scroll
from app.ui.sidebar import Sidebar
from app.ui.theme_tokens import AMBIENT_BASE, ctk_pair
from app.ui.widgets.ambient_background import AmbientBackground


class AppWindow(ctk.CTk):
    """Main application window."""

    def __init__(self) -> None:
        super().__init__()

        self.title("TAGR — Video clip tagging")
        self.minsize(1100, 680)
        self._maximize_to_screen()

        ctk.set_appearance_mode("dark")
        theme_path = Path(__file__).resolve().parent / "themes" / "tagr-glass.json"
        ctk.set_default_color_theme(str(theme_path))

        self.profile = load_active_profile()
        self.settings = load_settings()

        self.configure(fg_color=ctk_pair(AMBIENT_BASE))
        self.grid_columnconfigure(0, weight=0)
        self.grid_rowconfigure(0, weight=1)
        self._sidebar_pad = (8, 4)

        self._ambient = AmbientBackground(self)
        self._ambient.place(x=0, y=0, relwidth=1, relheight=1)

        self.process_videos_page = ProcessVideosPage(
            self,
            get_session=lambda: self.profile,
            get_settings=lambda: self.settings,
            on_profile_saved=self._on_profile_saved,
            on_go_home=None,
        )

        self.pages: dict[str, TaggingDashboardPage] = {
            "process_videos": self.process_videos_page,
        }

        self.sidebar = Sidebar(
            self,
            on_navigate=self.show_page,
            on_layout_change=self._sync_sidebar_layout,
        )
        self._sync_sidebar_layout()

        self.tk.call("lower", self._ambient._w)

        install_global_trackpad_scroll(self)

        self.show_page("process_videos")

    def _sync_sidebar_layout(self) -> None:
        lp, rp = self._sidebar_pad
        if self.sidebar.is_collapsed:
            self.sidebar.grid(row=0, column=0, sticky="nsw", padx=(6, 2), pady=(6, 8))
        else:
            self.sidebar.grid(row=0, column=0, sticky="nsw", padx=(lp, rp), pady=(6, 8))

    def _maximize_to_screen(self) -> None:
        self.update_idletasks()
        try:
            self.state("zoomed")
        except Exception:
            pass
        if sys.platform == "darwin":
            try:
                self.attributes("-zoomed", True)
            except Exception:
                pass
        width = self.winfo_screenwidth()
        height = self.winfo_screenheight()
        if width > 0 and height > 0:
            self.geometry(f"{width}x{height}+0+0")

    def show_page(self, page_id: str) -> None:
        page = self.pages.get(page_id)
        if page is None:
            return

        if hasattr(page, "tkraise"):
            page.tkraise()
        if page_id == "process_videos":
            if hasattr(page, "on_navigate"):
                page.on_navigate()
            if hasattr(page, "refresh"):
                page.refresh()

    def _on_profile_saved(self, profile: ClientProfile, *, reload_tags: bool = True) -> None:
        self.profile = profile
        if reload_tags and hasattr(self.process_videos_page, "refresh"):
            self.process_videos_page.refresh()

    def _on_settings_saved(self, settings: AppSettings) -> None:
        self.settings = settings