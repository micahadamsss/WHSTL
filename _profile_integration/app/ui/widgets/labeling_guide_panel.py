from __future__ import annotations

import customtkinter as ctk


def _card(master: ctk.CTkBaseClass, *, accent: str) -> ctk.CTkFrame:
    frame = ctk.CTkFrame(master, corner_radius=12, fg_color=accent)
    frame.grid_columnconfigure(0, weight=1)
    return frame


def _step_badge(parent: ctk.CTkFrame, number: int) -> None:
    badge = ctk.CTkLabel(
        parent,
        text=str(number),
        width=28,
        height=28,
        corner_radius=14,
        fg_color=("#8e5ec9", "#6b3fa0"),
        text_color=("white", "white"),
        font=ctk.CTkFont(size=14, weight="bold"),
    )
    badge.grid(row=0, column=0, rowspan=2, sticky="nw", padx=(14, 10), pady=14)


class LabelingGuidePanel(ctk.CTkFrame):
    """Visual walkthrough of the TAGR tagging workflow."""

    def __init__(self, master: ctk.CTkBaseClass, **kwargs) -> None:
        super().__init__(master, fg_color="transparent", **kwargs)
        self.grid_columnconfigure(0, weight=1)

        ctk.CTkLabel(
            self,
            text="How tagging works",
            font=ctk.CTkFont(size=26, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=8, pady=(4, 6))

        ctk.CTkLabel(
            self,
            text="Your filename is built left → right from the structure you set in Filename Structure.",
            font=ctk.CTkFont(size=14),
            text_color=("gray35", "gray65"),
            anchor="w",
            wraplength=720,
            justify="left",
        ).grid(row=1, column=0, sticky="w", padx=8, pady=(0, 16))

        flow = _card(self, accent=("#ebe4f5", "#2a1f3c"))
        flow.grid(row=2, column=0, sticky="ew", padx=4, pady=(0, 14))
        ctk.CTkLabel(
            flow,
            text="Basic Tag",
            font=ctk.CTkFont(size=16, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=16, pady=(14, 8))
        chain = ctk.CTkFrame(flow, fg_color="transparent")
        chain.grid(row=1, column=0, sticky="ew", padx=12, pady=(0, 14))
        parts = (
            "Game Tag",
            "Period",
            "Player",
            "Action",
            "Shot Rank",
        )
        for i, part in enumerate(parts):
            pill = ctk.CTkLabel(
                chain,
                text=part,
                font=ctk.CTkFont(size=13, weight="bold"),
                fg_color=("#d4c6e8", "#3d2f55"),
                corner_radius=8,
            )
            pill.pack(side="left", padx=3, pady=4, ipadx=10, ipady=6)
            if i < len(parts) - 1:
                ctk.CTkLabel(
                    chain,
                    text="→",
                    font=ctk.CTkFont(size=16, weight="bold"),
                    text_color=("gray45", "gray55"),
                ).pack(side="left", padx=2)

        example = _card(self, accent=("#f4f0fa", "#221830"))
        example.grid(row=3, column=0, sticky="ew", padx=4, pady=(0, 14))
        ctk.CTkLabel(
            example,
            text="Example — one clip",
            font=ctk.CTkFont(size=15, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=16, pady=(14, 6))
        steps = [
            "Start: 2627MBBvsDEP_.mp4  (game tag only)",
            "+ Period 2H → …_2H_….mp4",
            "+ Player 03 WEST → …_2H_03 WEST_….mp4",
            "+ Action 3PTR → …_2H_03 WEST_3PTR_….mp4",
            "+ Shot Rank 1 → once per clip at the end",
        ]
        inner = ctk.CTkFrame(example, fg_color="transparent")
        inner.grid(row=1, column=0, sticky="ew", padx=16, pady=(0, 14))
        for line in steps:
            ctk.CTkLabel(
                inner,
                text=line,
                font=ctk.CTkFont(family="Menlo", size=12),
                anchor="w",
                justify="left",
            ).pack(anchor="w", pady=2)

        row_idx = 4
        for number, title, body, mode in (
            (
                1,
                "Game tag",
                "Prefix for every clip in the folder. Edit it in the tag panel or Game Tag tab. Changing it updates the preview for all clips.",
                "replace",
            ),
            (
                2,
                "Period & Shot Rank",
                "Each pick replaces the previous value for this clip. Only one period and one Shot Rank on the filename.",
                "replace",
            ),
            (
                3,
                "Player & Action",
                "Player and Action are independent — each replaces its own tag on the clip. Set one without the other if you need to.",
                "replace",
            ),
            (
                4,
                "Custom / misc tags",
                "Behave like period: one value per clip unless your structure repeats them.",
                "replace",
            ),
        ):
            card = _card(self, accent=("#faf8fd", "#241a33"))
            card.grid(row=row_idx, column=0, sticky="ew", padx=4, pady=6)
            card.grid_columnconfigure(1, weight=1)
            _step_badge(card, number)
            mode_color = (
                ("#5a3488", "#9b6fd4")
                if mode == "stack"
                else ("#6b5b7a", "#7a6a8a")
            )
            mode_label = "STACK" if mode == "stack" else "REPLACE"
            header = ctk.CTkFrame(card, fg_color="transparent")
            header.grid(row=0, column=1, sticky="ew", padx=(0, 14), pady=(14, 4))
            header.grid_columnconfigure(0, weight=1)
            ctk.CTkLabel(
                header,
                text=title,
                font=ctk.CTkFont(size=16, weight="bold"),
                anchor="w",
            ).grid(row=0, column=0, sticky="w")
            chip = ctk.CTkLabel(
                header,
                text=mode_label,
                font=ctk.CTkFont(size=11, weight="bold"),
                fg_color=mode_color,
                corner_radius=6,
            )
            chip.grid(row=0, column=1, sticky="e", ipadx=8, ipady=2)
            ctk.CTkLabel(
                card,
                text=body,
                font=ctk.CTkFont(size=13),
                text_color=("gray30", "gray70"),
                anchor="w",
                wraplength=640,
                justify="left",
            ).grid(row=1, column=1, sticky="w", padx=(0, 14), pady=(0, 14))
            row_idx += 1

        keys = _card(self, accent=("#e8dff5", "#1a1228"))
        keys.grid(row=row_idx, column=0, sticky="ew", padx=4, pady=(10, 8))
        ctk.CTkLabel(
            keys,
            text="Dashboard shortcuts",
            font=ctk.CTkFont(size=16, weight="bold"),
            anchor="w",
        ).grid(row=0, column=0, sticky="w", padx=16, pady=(14, 8))
        shortcuts = (
            ("Return", "Apply rename, go to next clip, autoplay"),
            ("Delete / Backspace", "Reset clip — clear all tags (game tag only in preview)"),
            ("Section Clear", "Remove every instance of that tag type from the clip"),
            ("Space", "Play / pause video"),
            ("Tag hotkeys", "Keys you define in Tagging Setup (when not typing)"),
        )
        grid = ctk.CTkFrame(keys, fg_color="transparent")
        grid.grid(row=1, column=0, sticky="ew", padx=16, pady=(0, 14))
        for key, desc in shortcuts:
            row = ctk.CTkFrame(grid, fg_color="transparent")
            row.pack(fill="x", pady=3)
            ctk.CTkLabel(
                row,
                text=key,
                width=160,
                anchor="w",
                font=ctk.CTkFont(size=13, weight="bold"),
                text_color=("#6b3fa0", "#c4b5d9"),
            ).pack(side="left")
            ctk.CTkLabel(
                row,
                text=desc,
                anchor="w",
                font=ctk.CTkFont(size=13),
                text_color=("gray35", "gray65"),
            ).pack(side="left", fill="x", expand=True)