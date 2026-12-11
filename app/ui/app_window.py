from pathlib import Path

import customtkinter as ctk

from app.core.client_profile import ClientProfile
from app.core.profile_store import load_active_profile
from app.core.settings_store import AppSettings, load_settings
from app.ui.pages.home_page import HomePage
from app.ui.pages.process_videos import ProcessVideosPage
from app.ui.pages.settings import SettingsPage
from app.ui.sidebar import Sidebar


class AppWindow(ctk.CTk):
    """Main application window."""

    def __init__(self) -> None:
        super().__init__()

        self.title("WHSTL — Sports Video Relabeler")
        self.geometry("1280x800")
        self.minsize(1100, 680)

        ctk.set_appearance_mode("system")
        theme_path = Path(__file__).resolve().parent / "themes" / "whstl-purple.json"
        ctk.set_default_color_theme(str(theme_path))

        self.profile = load_active_profile()
        self.settings = load_settings()

        self.grid_columnconfigure(1, weight=1)
        self.grid_rowconfigure(0, weight=1)

        self.content = ctk.CTkFrame(self, corner_radius=0, fg_color="transparent")
        self.content.grid(row=0, column=1, sticky="nsew")
        self.content.grid_columnconfigure(0, weight=1)
        self.content.grid_rowconfigure(0, weight=1)

        self.home_page = HomePage(
            self.content,
            on_open_tagging=self._open_tagging_from_home,
        )

        self.process_videos_page = ProcessVideosPage(
            self.content,
            get_session=lambda: self.profile,
            get_settings=lambda: self.settings,
            on_profile_saved=self._on_profile_saved,
            on_go_home=lambda: self.show_page("home"),
        )

        self.pages: dict[str, ctk.CTkFrame] = {
            "home": self.home_page,
            "process_videos": self.process_videos_page,
            "settings": SettingsPage(
                self.content,
                settings=self.settings,
                on_settings_saved=self._on_settings_saved,
            ),
        }

        for page in self.pages.values():
            page.grid(row=0, column=0, sticky="nsew")

        self.sidebar = Sidebar(self, on_navigate=self.show_page)
        self.sidebar.grid(row=0, column=0, sticky="nsw")

        self.show_page("home")

    def show_page(self, page_id: str) -> None:
        page = self.pages.get(page_id)
        if page is None:
            return

        page.tkraise()
        if page_id == "home" and hasattr(self.home_page, "tkraise"):
            pass
        if page_id == "process_videos":
            if hasattr(page, "on_navigate"):
                page.on_navigate()
            if hasattr(page, "refresh"):
                page.refresh()

    def _open_tagging_from_home(self) -> None:
        self.show_page("process_videos")
        self.process_videos_page.begin_session()

    def _on_profile_saved(self, profile: ClientProfile, *, reload_tags: bool = True) -> None:
        self.profile = profile
        if reload_tags and hasattr(self.process_videos_page, "refresh"):
            self.process_videos_page.refresh()

    def _on_settings_saved(self, settings: AppSettings) -> None:
        self.settings = settings
