#!/usr/bin/env python3
"""Régénère le favicon et les icônes de la PWA (static/app/icons/) : la toque du
logo (scripts/toque.png) sur fond vert. Dépendance : Pillow (pip install Pillow)."""

import os

from PIL import Image, ImageDraw

VERT = (134, 156, 98, 255)
HERE = os.path.dirname(__file__)
STATIC = os.path.join(HERE, "..", "static")
OUT = os.path.join(STATIC, "app", "icons")


def make_icon(size, width=0.8, rounded=True):
    """Icône carrée ; width = largeur de la toque rapportée à celle de l'icône."""
    big = size * 4  # suréchantillonnage pour lisser les coins
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    radius = big * 0.18 if rounded else 0
    ImageDraw.Draw(img).rounded_rectangle([0, 0, big, big], radius=radius, fill=VERT)
    toque = Image.open(os.path.join(HERE, "toque.png"))
    w = int(big * width)
    toque = toque.resize((w, w * toque.height // toque.width), Image.LANCZOS)
    img.alpha_composite(toque, ((big - w) // 2, (big - toque.height) // 2))
    return img.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    make_icon(192).save(f"{OUT}/icon-192.png")
    make_icon(512).save(f"{OUT}/icon-512.png")
    # la maskable garde son contenu dans le cercle central (zone sûre)
    make_icon(512, width=0.62, rounded=False).save(f"{OUT}/icon-maskable-512.png")
    # iOS masque lui-même : fond plein, ni coins arrondis ni transparence
    make_icon(180, rounded=False).convert("RGB").save(f"{OUT}/apple-touch-icon.png")
    make_icon(64, width=0.9).save(f"{STATIC}/favicon.png")
    print("Icônes régénérées dans", os.path.normpath(OUT))
