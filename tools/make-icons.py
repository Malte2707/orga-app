#!/usr/bin/env python3
"""Erzeugt die App-Icons (PNG) ohne Fremdbibliotheken: blaue Fläche mit weißem Haken in einer Liste.
Aufruf: python3 tools/make-icons.py  (aus dem Projektordner)"""
import math
import struct
import zlib
from pathlib import Path

BG = (47, 93, 138)
FG = (255, 255, 255)
SOFT = (150, 182, 214)


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def render(size, pad=0.0, rounded=False):
    """pad: Anteil Rand (für maskable). Koordinaten im Einheitsquadrat."""
    ss = 3  # Supersampling für weiche Kanten
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(ss):
                for sx in range(ss):
                    u = (x + (sx + 0.5) / ss) / size
                    v = (y + (sy + 0.5) / ss) / size
                    alpha = 1.0
                    if rounded:
                        r = 0.22
                        cx = min(max(u, r), 1 - r)
                        cy = min(max(v, r), 1 - r)
                        if math.hypot(u - cx, v - cy) > r:
                            alpha = 0.0
                    # Inhalt in das innere Quadrat abbilden
                    s = 1 - 2 * pad
                    iu, iv = (u - pad) / s, (v - pad) / s
                    col = BG
                    # drei Listenzeilen rechts
                    for ly in (0.33, 0.5, 0.67):
                        if seg_dist(iu, iv, 0.5, ly, 0.76, ly) < 0.035:
                            col = SOFT
                    # Haken links-mittig
                    w = 0.06
                    if seg_dist(iu, iv, 0.2, 0.5, 0.3, 0.62) < w or seg_dist(iu, iv, 0.3, 0.62, 0.45, 0.36) < w:
                        col = FG
                    acc[0] += col[0] * alpha
                    acc[1] += col[1] * alpha
                    acc[2] += col[2] * alpha
                    acc[3] += 255 * alpha
            n = ss * ss
            a = acc[3] / n
            if a > 0:
                row += bytes([int(acc[0] / acc[3] * 255), int(acc[1] / acc[3] * 255), int(acc[2] / acc[3] * 255), int(a)])
            else:
                row += bytes([0, 0, 0, 0])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


out = Path(__file__).resolve().parent.parent / "icons"
out.mkdir(exist_ok=True)
(out / "icon-192.png").write_bytes(render(192, rounded=True))
(out / "icon-512.png").write_bytes(render(512, rounded=True))
(out / "icon-maskable-512.png").write_bytes(render(512, pad=0.1))
(out / "apple-touch-icon.png").write_bytes(render(180))  # iOS rundet selbst ab
print("Icons erzeugt in", out)
