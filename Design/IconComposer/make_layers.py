"""Calques de l'icône de Cairn pour Icon Composer (macOS 26).

Un cairn de quatre galets en dégradé (violet, bleu, turquoise, jaune orangé), sur un fond clair
ou nuit selon l'apparence. Même méthode que Nuvora : ce script écrit les calques ici, copie dans
src-tauri/icons/AppIcon.icon/Assets ceux qu'utilise l'icône, écrit src-tauri/icons/AppIcon.icon/icon.json
(fond clair et fond sombre) et assemble Design/Cairn-icon.svg et Design/Cairn-icon-dark.svg
(icônes complètes, pour le README, le site et la génération des PNG).

    python3 Design/IconComposer/make_layers.py

Pour ajuster une forme ou une teinte, modifier les valeurs ci-dessous et relancer le script.
"""
import json
import shutil
from pathlib import Path

HERE = Path(__file__).parent
ICON = HERE.parent.parent / "src-tauri" / "icons" / "AppIcon.icon"
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">\n'

# Fond : presque blanc en clair, nuit en sombre (les mêmes que Nuvora)
LIGHT_TOP, LIGHT_BOTTOM = "#FFFFFF", "#E9ECFF"
DARK_TOP, DARK_BOTTOM = "#262B45", "#11152A"

# Galets, de bas en haut : centre (x, y), largeur, hauteur, inclinaison (degrés), dégradé (haut, bas)
STONES = [
    (512, 743, 640, 190, -3, "#A070FF", "#5A46F5"),
    (490, 556, 480, 160, 4, "#2E9BFF", "#3566FA"),
    (528, 396, 350, 136, -6, "#34E3C9", "#12A594"),
    (504, 260, 220, 112, 7, "#FFD36B", "#FF8A4C"),
]


def pebble_path(w, h):
    """Galet : dessus bombé, dessous un peu plus plat, centré sur l'origine."""
    a, top, bot, k = w / 2, h * 0.56, h * 0.44, 0.56
    return (f"M {-a} 0 C {-a} {-top * k * 1.05:.1f} {-a * k:.1f} {-top:.1f} 0 {-top:.1f} "
            f"C {a * k:.1f} {-top:.1f} {a} {-top * k * 1.05:.1f} {a} 0 "
            f"C {a} {bot * k:.1f} {a * k * 1.05:.1f} {bot:.1f} 0 {bot:.1f} "
            f"C {-a * k * 1.05:.1f} {bot:.1f} {-a} {bot * k:.1f} {-a} 0 Z")


def stone_layer(i):
    cx, cy, w, h, tilt, top, bottom = STONES[i]
    return HEAD + f"""  <defs>
    <linearGradient id="stone" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/>
    </linearGradient>
  </defs>
  <path transform="translate({cx} {cy}) rotate({tilt})" fill="url(#stone)" d="{pebble_path(w, h)}"/>
</svg>
"""


def background(top, bottom):
    return HEAD + f"""  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
</svg>
"""


# Galet n° 1 = celui du bas
STONE_FILES = [f"2-galet-{i + 1}.svg" for i in range(len(STONES))]
LAYERS = {
    # Fond : référence seulement (dans l'icône, c'est le dégradé de fond d'Icon Composer)
    "1-fond.svg": background(LIGHT_TOP, LIGHT_BOTTOM),
    "1-fond-sombre.svg": background(DARK_TOP, DARK_BOTTOM),
    **{name: stone_layer(i) for i, name in enumerate(STONE_FILES)},
}


def hex_to_p3(hex_color):
    """Couleur hexadécimale en « display-p3:r,g,b,a » (approximation sRGB)."""
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return f"display-p3:{r:.5f},{g:.5f},{b:.5f},1.00000"


ICON_JSON = {
    # Fond clair par défaut, fond nuit en apparence sombre (macOS gère aussi les styles transparent et teinté)
    "fill-specializations": [
        {"value": {"linear-gradient": [hex_to_p3(LIGHT_TOP), hex_to_p3(LIGHT_BOTTOM)]}},
        {"appearance": "dark", "value": {"linear-gradient": [hex_to_p3(DARK_TOP), hex_to_p3(DARK_BOTTOM)]}},
    ],
    # Un groupe par galet, du haut (premier, au premier plan) vers le bas : chacun projette son ombre sur le suivant
    "groups": [
        {
            "layers": [{"image-name": name, "name": name[:-4]}],
            "name": f"Galet {i + 1}",
            "shadow": {"kind": "neutral", "opacity": 0.4},
            "translucency": {"enabled": True, "value": 0.15},
        }
        for i, name in reversed(list(enumerate(STONE_FILES)))
    ],
    "supported-platforms": {"circles": ["watchOS"], "squares": "shared"},
}


def composite(fond, dark):
    """Icône complète en un seul SVG (README, site, PNG) : calques superposés, coins arrondis comme sur macOS."""
    def inner(svg, suffix):
        body = svg.split("\n", 1)[1].rsplit("</svg>", 1)[0]
        for name in ["bg", "stone"]:
            body = body.replace(f'id="{name}"', f'id="{name}{suffix}"').replace(f"url(#{name})", f"url(#{name}{suffix})")
        return body

    shadow = ('  <filter id="soft" x="-20%" y="-20%" width="140%" height="150%">'
              '<feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#1B1F5C" '
              f'flood-opacity="{0.45 if dark else 0.28}"/></filter>\n')
    stones = "".join(f'  <g filter="url(#soft)">\n{inner(LAYERS[name], str(i + 1))}  </g>\n' for i, name in enumerate(STONE_FILES))
    return (HEAD + '  <clipPath id="squircle"><rect width="1024" height="1024" rx="229"/></clipPath>\n' + shadow
            + '  <g clip-path="url(#squircle)">\n' + inner(LAYERS[fond], "0") + stones + "  </g>\n</svg>\n")


if __name__ == "__main__":
    assets = ICON / "Assets"
    assets.mkdir(parents=True, exist_ok=True)
    for name, svg in LAYERS.items():
        (HERE / name).write_text(svg, encoding="utf-8")
        if not name.startswith("1-fond"):
            shutil.copy(HERE / name, assets / name)
    (ICON / "icon.json").write_text(json.dumps(ICON_JSON, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (HERE.parent / "Cairn-icon.svg").write_text(composite("1-fond.svg", False), encoding="utf-8")
    (HERE.parent / "Cairn-icon-dark.svg").write_text(composite("1-fond-sombre.svg", True), encoding="utf-8")
    print("Calques écrits dans", HERE)
    print("Icône :", ICON)
