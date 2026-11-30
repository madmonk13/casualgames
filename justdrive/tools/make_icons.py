"""Draws the Just Drive app icons into icons/ (a red sports car from behind, climbing a steep
city street between buildings toward the crest of a hill).

Usage: python3 tools/make_icons.py   (needs Pillow)
Everything important sits inside the central 80% so the icon also works as a
maskable icon on Android.
"""
import os
from PIL import Image, ImageDraw

S = 1024  # draw large, then downscale for smooth edges
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
CREST = 470  # where the street tips over the hill
VANISH = (512, CREST - 60)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def road_x(u, y):
    """x on the street: u = -1 at the left kerb, 1 at the right, narrowing toward the crest."""
    t = (y - VANISH[1]) / (S - VANISH[1])
    return VANISH[0] + u * 560 * t


def building(d, x0, x1, top, wall, side):
    """A building face from x0 to x1 standing on the street edge, with rows of windows."""
    d.rectangle([x0, top, x1, S], fill=wall)
    w = x1 - x0
    for row in range(top + 26, S, 64):
        for k in range(3):
            wx0 = x0 + w * (0.12 + k * 0.3)
            d.rectangle([wx0, row, wx0 + w * 0.18, row + 34], fill=(0x3a, 0x51, 0x70))
    # a darker edge on the side facing the street
    if side < 0:
        d.rectangle([x1 - 14, top, x1, S], fill=lerp(wall, (0, 0, 0), 0.25))
    else:
        d.rectangle([x0, top, x0 + 14, S], fill=lerp(wall, (0, 0, 0), 0.25))


def draw():
    img = Image.new("RGB", (S, S))
    d = ImageDraw.Draw(img)
    top, bottom = (0x4f, 0xa3, 0xe3), (0xd4, 0xec, 0xff)
    for y in range(S):
        d.line([(0, y), (S, y)], fill=lerp(top, bottom, min(1, y / CREST)))
    d.ellipse([690, 110, 800, 220], fill=(0xff, 0xf3, 0xc8))
    for cx, cy, r in [(250, 170, 46), (310, 150, 60), (372, 176, 42)]:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill="white")

    # distant towers over the crest, then the buildings lining the street
    for x0, x1, t in [(330, 410, 250), (420, 480, 300), (540, 610, 270), (620, 690, 320)]:
        d.rectangle([x0, t, x1, CREST], fill=(0xb9, 0xc6, 0xd6))
    building(d, -40, 170, 140, (0xd8, 0xc0, 0xa4), -1)
    building(d, 170, 300, 300, (0xe6, 0xc8, 0xb8), -1)
    building(d, 724, 854, 280, (0xc6, 0xd0, 0xda), 1)
    building(d, 854, 1064, 120, (0xf1, 0xe4, 0xd4), 1)

    # sidewalks and the street climbing to the crest
    d.polygon([(road_x(-1.35, CREST), CREST), (road_x(1.35, CREST), CREST), (road_x(1.35, S), S), (road_x(-1.35, S), S)], fill=(0xc4, 0xc2, 0xbc))
    d.polygon([(road_x(-1.0, CREST), CREST), (road_x(1.0, CREST), CREST), (road_x(1.0, S), S), (road_x(-1.0, S), S)], fill=(0x55, 0x58, 0x5f))
    # double yellow down the middle, dashed white lanes either side, a crossing at the crest
    for u in (-0.03, 0.03):
        d.polygon([(road_x(u - 0.012, CREST), CREST), (road_x(u + 0.012, CREST), CREST), (road_x(u + 0.012, S), S), (road_x(u - 0.012, S), S)], fill=(0xf2, 0xc2, 0x30))
    for u in (-0.5, 0.5):
        y, step = CREST + 10, 40
        while y < S:
            y1 = min(S, y + step * 0.5)
            d.polygon([(road_x(u - 0.012, y), y), (road_x(u + 0.012, y), y), (road_x(u + 0.012, y1), y1), (road_x(u - 0.012, y1), y1)], fill=(0xf4, 0xf4, 0xee))
            y += step
            step *= 1.35
    for k in range(9):
        u0 = -0.9 + k * 0.2
        d.polygon([(road_x(u0, CREST + 4), CREST + 4), (road_x(u0 + 0.1, CREST + 4), CREST + 4), (road_x(u0 + 0.1, CREST + 30), CREST + 30), (road_x(u0, CREST + 30), CREST + 30)], fill=(0xf4, 0xf4, 0xee))

    # the car from behind
    red, dark, white, glass = (0xe8, 0x4a, 0x3a), (0x1b, 0x1c, 0x20), (0xf7, 0xf7, 0xf2), (0x2b, 0x3a, 0x4a)
    cx, base = 512, 860
    d.rounded_rectangle([cx - 250, base - 40, cx - 160, base + 40], radius=18, fill=dark)  # tyres
    d.rounded_rectangle([cx + 160, base - 40, cx + 250, base + 40], radius=18, fill=dark)
    d.polygon([(cx - 170, base - 300), (cx + 170, base - 300), (cx + 225, base - 200), (cx - 225, base - 200)], fill=red)  # cabin
    d.polygon([(cx - 140, base - 285), (cx + 140, base - 285), (cx + 185, base - 210), (cx - 185, base - 210)], fill=glass)
    d.rounded_rectangle([cx - 270, base - 210, cx + 270, base + 10], radius=34, fill=red)  # body
    d.rectangle([cx - 52, base - 300, cx - 18, base + 10], fill=white)  # racing stripes
    d.rectangle([cx + 18, base - 300, cx + 52, base + 10], fill=white)
    d.rounded_rectangle([cx - 285, base - 250, cx + 285, base - 215], radius=10, fill=white)  # spoiler
    d.rectangle([cx - 200, base - 225, cx - 180, base - 205], fill=dark)
    d.rectangle([cx + 180, base - 225, cx + 200, base - 205], fill=dark)
    d.rounded_rectangle([cx - 245, base - 150, cx - 140, base - 112], radius=10, fill=(0xff, 0x3a, 0x30))  # tail lights
    d.rounded_rectangle([cx + 140, base - 150, cx + 245, base - 112], radius=10, fill=(0xff, 0x3a, 0x30))
    d.rounded_rectangle([cx - 275, base - 15, cx + 275, base + 25], radius=12, fill=dark)  # bumper
    return img


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    big = draw()
    for name, size in [("icon-512.png", 512), ("icon-maskable-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180), ("favicon-32.png", 32)]:
        big.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name))
    print("wrote", OUT)
