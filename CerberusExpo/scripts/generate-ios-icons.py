#!/usr/bin/env python3
"""Builds the iOS app icon variants in assets/. Needs rsvg-convert and Pillow.

Light is opaque on white (the App Store refuses a large icon with transparency). Dark and tinted (iOS 18+) are
transparent, so the system draws its own ground behind them.
"""
import subprocess
from io import BytesIO
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / "assets"

WHITE, GRAY, DARK, SLATE, BLUE, BODY = "#ffffff", "#808b98", "#29313e", "#424c5c", "#159cf8", "#1a202b"
# The tinted variant must be grayscale; the system colors it by brightness.
TINTED = {WHITE: "#ffffff", GRAY: "#999999", DARK: "#3d3d3d", SLATE: "#595959", BLUE: "#d0d0d0", BODY: "#1f1f1f"}

# The crown's silhouette: filled with the body color, so the white facets still read on a white ground.
SILHOUETTE = "512,176 615,433 667,296 815,619 512,849 209,619 357,296 409,433"
# Stroked under the body at twice the width, so only the outer half shows.
OUTLINE_WIDTH = 16

FACETS = [
    (GRAY, "357,296 357,431 279,600 209,619"),
    (GRAY, "667,296 667,431 745,600 815,619"),
    (WHITE, "209,619 279,600 512,777 745,600 815,619 512,849"),
    (DARK, "357,296 467,587 423,663 357,466"),
    (DARK, "667,296 557,587 601,663 667,466"),
    (WHITE, "512,176 512,329 437,512 409,433"),
    (GRAY, "512,176 615,433 584,510 512,329"),
    (GRAY, "512,329 512,510 467,587 437,512"),
    (SLATE, "512,329 584,510 557,587 512,510"),
    (BLUE, "512,589 559,668 512,741 465,668"),
]


def render(color=lambda c: c):
    polygons = "".join(f'<polygon points="{points}" fill="{color(fill)}"/>' for fill, points in FACETS)
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">'
        f'<polygon points="{SILHOUETTE}" fill="none" stroke="{color(GRAY)}" stroke-width="{OUTLINE_WIDTH * 2}"/>'
        f'<polygon points="{SILHOUETTE}" fill="{color(BODY)}"/>{polygons}</svg>'
    )
    png = subprocess.run(["rsvg-convert"], input=svg.encode(), capture_output=True, check=True).stdout
    return Image.open(BytesIO(png)).convert("RGBA")


art = render()
light = Image.new("RGBA", art.size, WHITE)
light.alpha_composite(art)
light.convert("RGB").save(ASSETS / "ios-icon-light.png", optimize=True)
art.save(ASSETS / "ios-icon-dark.png", optimize=True)
render(TINTED.__getitem__).save(ASSETS / "ios-icon-tinted.png", optimize=True)
