"""TAGR visual design tokens (Tagr glass / dark). UI constants only — wiring in later steps."""

from __future__ import annotations

# —— Core palette ——
GRAPHITE = "#07080C"
INK = "#14161D"
INK_ELEVATED = "#1A1D26"
MIST = "#F2F4F8"
MIST_MUTED = "#9CA3AF"

SIGNAL = "#8B9BFF"
SIGNAL_TEXT = "#C7CEFF"
MINT = "#5EEAD4"
MINT_TEXT = "#A8F5E8"

PRIMARY_TEXT_ON_GRADIENT = "#0B0C10"
PRIMARY_GRADIENT_START = "#A3AFFF"
PRIMARY_GRADIENT_END = "#7686FF"
# Solid stand-in for CTk (no native button gradients)
PRIMARY_BUTTON_FG = "#8B9BFF"
PRIMARY_BUTTON_HOVER = "#9FADFF"

# —— Ambient glow (canvas / background, steps 2+) ——
GLOW_VIOLET = "#5B6CFF"
GLOW_MINT = "#2DD4BF"
GLOW_PURPLE = "#C084FC"
AMBIENT_BASE = "#000000"
AMBIENT_PURPLE = "#582c83"
AMBIENT_GOLD = "#f5c65d"

# —— Glass (simulated translucency via blend; no #RRGGBBAA on macOS Tk) ——
def _parse_hex(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    if len(value) != 6:
        raise ValueError(f"expected #RRGGBB, got {color!r}")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def blend_hex(base: str, accent: str, weight: float) -> str:
    """Linear blend; weight 0 = base, 1 = accent."""
    weight = max(0.0, min(1.0, weight))
    br, bg, bb = _parse_hex(base)
    ar, ag, ab = _parse_hex(accent)
    r = int(br + (ar - br) * weight)
    g = int(bg + (ag - bg) * weight)
    b = int(bb + (ab - bb) * weight)
    return f"#{r:02x}{g:02x}{b:02x}"


# Panel: gradient surface (see glass_card) + bright grey border only.
PANEL_SURFACE = blend_hex(AMBIENT_BASE, MIST, 0.22)
PANEL_BORDER = blend_hex(AMBIENT_BASE, MIST, 0.52)
PANEL_BORDER_DIM = blend_hex(AMBIENT_BASE, MIST, 0.32)

# Back-compat names used across the app.
GLASS_FILL = PANEL_SURFACE
GLASS_FILL_TOP = PANEL_SURFACE
GLASS_BORDER = PANEL_BORDER
GLASS_BORDER_DIM = PANEL_BORDER_DIM
GLASS_HIGHLIGHT = blend_hex(GRAPHITE, "#FFFFFF", 0.22)
GLASS_SHADOW = "#000000"

# Secondary control surfaces
SECONDARY_FILL = "#1C1F27"  # ~8% white lift on ink
SECONDARY_BORDER = "#3A3D48"  # ~20% white on ink

# —— Tag pill tints (blended solids, not alpha hex) ——
PILL_NEUTRAL_BG = "#1B1E26"
PILL_NEUTRAL_BORDER = "#343843"
PILL_SIGNAL_BG = "#252B45"
PILL_SIGNAL_BORDER = "#6E7ADB"
PILL_MINT_BG = "#1E2E2C"
PILL_MINT_BORDER = "#4BA894"

# —— Radii ——
RADIUS_PANEL = 26
RADIUS_CARD = 20
RADIUS_CONTROL = 12
RADIUS_PILL = 1000

# —— Typography ——
FONT_FAMILY = "SF Pro Display"
FONT_FALLBACK = "Inter"
FONT_SIZE_BODY = 13
FONT_SIZE_LABEL = 11
FONT_TRACKING_HEADING = -0.035  # em; apply via spacing in widgets where supported
FONT_TRACKING_LABEL = 0.14  # em, uppercase labels

# —— Touch ——
MIN_TOUCH_TARGET = 44

# CTk JSON themes use [light, dark] pairs; app runs dark-only (see app_window).
def ctk_pair(dark: str, light: str | None = None) -> list[str]:
    """Return CustomTkinter theme color pair; dark value used when appearance is dark."""
    if light is None:
        light = dark
    return [light, dark]


def shell_frame_kwargs() -> dict:
    """Layout shell on the gradient canvas — no opaque fill behind glass cards."""
    return {
        "fg_color": "transparent",
        "bg_color": "transparent",
        "border_width": 0,
        "corner_radius": 0,
    }


def glass_panel_kwargs(*, radius: int = RADIUS_PANEL) -> dict:
    """Legacy flat panel kwargs (prefer GlassCard)."""
    fill = ctk_pair(PANEL_SURFACE)
    return {
        "fg_color": fill,
        "bg_color": ctk_pair(AMBIENT_BASE),
        "border_color": ctk_pair(PANEL_BORDER),
        "border_width": 1,
        "corner_radius": radius,
    }