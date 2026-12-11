from __future__ import annotations

from pathlib import Path

import customtkinter as ctk

try:
    import cv2
    from PIL import Image
except ImportError:  # pragma: no cover
    cv2 = None  # type: ignore
    Image = None  # type: ignore


def _format_time(seconds: float) -> str:
    if seconds < 0 or seconds != seconds:  # NaN
        return "0:00"
    total = int(seconds)
    mins, secs = divmod(total, 60)
    return f"{mins}:{secs:02d}"


class VideoPlayer(ctk.CTkFrame):
    """In-app preview with play/pause and scrubbing."""

    def __init__(self, master: ctk.CTkBaseClass, **kwargs) -> None:
        super().__init__(master, **kwargs)
        self._cap: cv2.VideoCapture | None = None
        self._playing = False
        self._after_id: str | None = None
        self._current_path: Path | None = None
        self._max_size = (640, 360)
        self._frame_count = 0
        self._fps = 24.0
        self._frame_index = 0
        self._scrubbing = False
        self._syncing_slider = False
        self._display_size: tuple[int, int] = (0, 0)
        self._ctk_image: ctk.CTkImage | None = None
        self._scrub_frame_target: int | None = None
        self._chrome_height = 96

        self.grid_rowconfigure(0, weight=1)
        self.grid_columnconfigure(0, weight=1)
        self.bind("<Configure>", self._on_player_resize, add="+")

        self.display = ctk.CTkLabel(
            self,
            text="Open a video from Finder to preview",
            font=ctk.CTkFont(size=14),
            text_color=("gray40", "gray60"),
            wraplength=360,
            justify="center",
        )
        self.display.grid(row=0, column=0, sticky="nsew", padx=2, pady=2)
        self.display.bind("<Button-1>", self._on_display_click)

        scrub_row = ctk.CTkFrame(self, fg_color="transparent")
        scrub_row.grid(row=1, column=0, sticky="ew", padx=6, pady=(0, 2))
        scrub_row.grid_columnconfigure(1, weight=1)

        self.time_label = ctk.CTkLabel(
            scrub_row,
            text="0:00 / 0:00",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            width=100,
            anchor="w",
        )
        self.time_label.grid(row=0, column=0, sticky="w", padx=(4, 8))

        self.scrub_slider = ctk.CTkSlider(
            scrub_row,
            from_=0,
            to=1,
            number_of_steps=1,
            command=self._on_scrub_changed,
        )
        self.scrub_slider.grid(row=0, column=1, sticky="ew", padx=(0, 4))
        self.scrub_slider.set(0)
        self.scrub_slider.bind("<ButtonPress-1>", self._on_scrub_press)
        self.scrub_slider.bind("<ButtonRelease-1>", self._on_scrub_release)
        self.scrub_slider.bind("<B1-Motion>", self._on_scrub_motion)

        controls = ctk.CTkFrame(self, fg_color="transparent")
        controls.grid(row=2, column=0, sticky="ew", padx=6, pady=(0, 4))
        ctk.CTkButton(controls, text="Play", width=72, command=self.play).pack(
            side="left", padx=4
        )
        ctk.CTkButton(controls, text="Pause", width=72, command=self.pause).pack(
            side="left", padx=4
        )
        ctk.CTkButton(controls, text="Replay", width=72, command=self.replay).pack(
            side="left", padx=4
        )

        self.name_label = ctk.CTkLabel(
            controls,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=("gray40", "gray60"),
            anchor="w",
        )
        self.name_label.pack_forget()

    @property
    def current_path(self) -> Path | None:
        return self._current_path

    def load(self, path: Path, *, autoplay: bool = False) -> None:
        self.stop()
        if cv2 is None or Image is None:
            self.display.configure(
                image=None,
                text="Install opencv-python and Pillow for in-app playback:\npip install opencv-python Pillow",
            )
            return

        if not path.is_file():
            self.display.configure(image=None, text="File not found.")
            return

        cap = cv2.VideoCapture(str(path))
        if not cap.isOpened():
            self.display.configure(image=None, text="Could not open this video format.")
            return

        try:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:
            pass

        self._cap = cap
        self._current_path = path
        self._fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
        if self._fps <= 0:
            self._fps = 24.0
        self._frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        if self._frame_count < 1:
            self._frame_count = 1

        max_index = max(self._frame_count - 1, 1)
        self.scrub_slider.configure(from_=0, to=max_index, number_of_steps=max_index)

        self._frame_index = 0
        self._display_size = (0, 0)
        self._sync_slider(0)
        self.name_label.configure(text=path.name)
        self.after(50, self._on_player_resize)
        self._seek_and_show(0)
        if autoplay:
            self.play()
        else:
            self.pause()

    def play(self) -> None:
        if not self._cap:
            return
        if self._frame_index >= self._frame_count - 1:
            self._seek_and_show(0)
        self._playing = True
        self._schedule_next()

    def toggle_play_pause(self) -> None:
        if self._playing:
            self.pause()
        else:
            self.play()

    def _on_display_click(self, _event) -> None:
        if not self._cap:
            return
        self.toggle_play_pause()

    def pause(self) -> None:
        self._playing = False
        if self._after_id:
            self.after_cancel(self._after_id)
            self._after_id = None

    def replay(self) -> None:
        self._seek_and_show(0)
        self.play()

    def stop(self) -> None:
        self.pause()
        if self._cap:
            self._cap.release()
            self._cap = None
        self._frame_count = 0
        self._frame_index = 0
        self._current_path = None

    def _on_scrub_press(self, _event) -> None:
        self._scrubbing = True
        self.pause()

    def _on_scrub_release(self, _event) -> None:
        self._scrubbing = False

    def _on_scrub_motion(self, _event) -> None:
        self._scrubbing = True
        if self._syncing_slider or not self._cap:
            return
        self._on_scrub_changed(float(self.scrub_slider.get()))

    def _on_scrub_changed(self, value: float) -> None:
        if self._syncing_slider or not self._cap:
            return
        index = int(round(value))
        if self._scrubbing and index == self._frame_index:
            return
        self._scrub_frame_target = index
        self._seek_and_show(index)

    def _seek_and_show(self, frame_index: int) -> None:
        if not self._cap or cv2 is None:
            return
        max_index = max(self._frame_count - 1, 0)
        frame_index = max(0, min(frame_index, max_index))
        self._frame_index = frame_index
        if self._fps > 0:
            self._cap.set(cv2.CAP_PROP_POS_MSEC, (frame_index / self._fps) * 1000.0)
        else:
            self._cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
        ok, frame = self._cap.read()
        if not ok:
            self._cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
            ok, frame = self._cap.read()
        if not ok:
            return
        self._frame_index = max(0, int(self._cap.get(cv2.CAP_PROP_POS_FRAMES)) - 1)
        self._paint_frame(frame, fast=self._scrubbing)
        self._sync_slider(self._frame_index)
        self._update_time_label()
        if self._scrubbing:
            self.update_idletasks()

    def _sync_slider(self, frame_index: int) -> None:
        self._syncing_slider = True
        try:
            self.scrub_slider.set(frame_index)
        finally:
            self._syncing_slider = False

    def _update_time_label(self) -> None:
        current = self._frame_index / self._fps if self._fps > 0 else 0
        total = self._frame_count / self._fps if self._fps > 0 else 0
        self.time_label.configure(
            text=f"{_format_time(current)} / {_format_time(total)}"
        )

    def _on_player_resize(self, event=None) -> None:
        if event is not None and event.widget is not self:
            return
        w = max(self.winfo_width() - 8, 240)
        h = max(self.winfo_height() - self._chrome_height, 160)
        if (w, h) == self._max_size:
            return
        self._max_size = (w, h)
        self._display_size = (0, 0)
        if self._cap and not self._playing:
            self._seek_and_show(self._frame_index)

    def _display_dimensions(self, width: int, height: int) -> tuple[int, int]:
        max_w, max_h = self._max_size
        if width <= 0 or height <= 0:
            return max_w, max_h
        scale = min(max_w / width, max_h / height)
        return max(int(width * scale), 1), max(int(height * scale), 1)

    def _schedule_next(self) -> None:
        if not self._playing or not self._cap or self._scrubbing:
            return
        ok, frame = self._cap.read()
        if not ok:
            self._cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            self._frame_index = 0
            ok, frame = self._cap.read()
            if not ok:
                self.pause()
                return
        pos = int(self._cap.get(cv2.CAP_PROP_POS_FRAMES))
        self._frame_index = max(0, min(pos - 1, self._frame_count - 1))
        self._paint_frame(frame)
        self._sync_slider(self._frame_index)
        self._update_time_label()
        delay = max(int(1000 / self._fps), 20)
        self._after_id = self.after(delay, self._schedule_next)

    def _paint_frame(self, frame, *, fast: bool = False) -> None:
        if cv2 is None or Image is None:
            return
        height, width = frame.shape[:2]
        tw, th = self._display_dimensions(width, height)
        if (tw, th) != self._display_size:
            self._display_size = (tw, th)
        interp = cv2.INTER_NEAREST if fast else cv2.INTER_LINEAR
        small = cv2.resize(frame, (tw, th), interpolation=interp)
        rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(rgb)
        self._ctk_image = ctk.CTkImage(
            light_image=image,
            dark_image=image,
            size=(tw, th),
        )
        self.display.configure(image=self._ctk_image, text="")
        self.display._tagr_image = self._ctk_image  # prevent GC
