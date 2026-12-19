import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImagePlus, Search } from "lucide-react";
import { FOLDER_ICONS } from "./folderIcons";
import { Swatches } from "./Swatches";

// Les emojis et leurs noms français viennent du projet emojibase (licence MIT).
type EmojiRow = [emoji: string, text: string, group: number];

const GROUPS = [0, 1, 3, 4, 5, 6, 7, 8, 9];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Tab = "emoji" | "icons" | "image";

/** Choix de l'icône d'un dossier : un emoji (avec recherche), une icône, ou une image à soi. */
export function IconPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("emoji");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(0);
  const [rows, setRows] = useState<EmojiRow[]>([]);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  // Couleur appliquée aux icônes (les emojis et les images gardent la leur)
  const [color, setColor] = useState<number | null>(() => {
    const c = value.startsWith("lucide:") ? value.split(":")[2] : undefined;
    return c === undefined ? null : Number(c);
  });
  const withColor = (name: string, c: number | null) => `lucide:${name}${c === null ? "" : `:${c}`}`;

  // Les données (environ 150 Ko) ne sont chargées qu'à l'ouverture de l'onglet
  useEffect(() => {
    if (tab !== "emoji" || rows.length > 0) return;
    void import("./emoji-fr.json").then((m) => {
      setRows((m.default as EmojiRow[]).map(([e, text, g]) => [e, norm(text), g]));
    });
  }, [tab, rows.length]);

  const shown = useMemo(() => {
    const q = norm(query.trim());
    if (q) return rows.filter((r) => r[1].includes(q)).slice(0, 180);
    return rows.filter((r) => r[2] === group);
  }, [rows, query, group]);

  // L'image choisie est réduite à 64 px : elle reste légère dans la base. Une photo est recadrée au carré ;
  // un SVG est redimensionné en entier, sans recadrage.
  const drawIcon = (src: string, isSvg: boolean, done: () => void) => {
    const img = new Image();
    img.onload = () => {
      const size = 64;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      const w = img.naturalWidth || size;
      const h = img.naturalHeight || size;
      if (isSvg) {
        const scale = size / Math.max(w, h);
        ctx?.drawImage(img, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale);
      } else {
        const side = Math.min(w, h);
        ctx?.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
      }
      done();
      onChange(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      done();
      setError(t("iconPicker.imageError"));
    };
    img.src = src;
  };

  // Un SVG n'a pas toujours de taille (seulement une « viewBox ») ou en a une qui ne correspond pas à son dessin :
  // on lui donne une viewBox et une taille fixes pour qu'il soit dessiné en entier
  const fixSvg = (text: string): string | null => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const svg = doc.documentElement;
    if (svg.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
    const num = (v: string | null) => {
      const n = parseFloat(v ?? "");
      return Number.isFinite(n) && n > 0 && !(v ?? "").trim().endsWith("%") ? n : null;
    };
    let box = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
    if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) {
      const w = num(svg.getAttribute("width"));
      const h = num(svg.getAttribute("height"));
      if (!w || !h) return text;
      box = [0, 0, w, h];
      svg.setAttribute("viewBox", box.join(" "));
    }
    const scale = 256 / Math.max(box[2], box[3]);
    svg.setAttribute("width", String(box[2] * scale));
    svg.setAttribute("height", String(box[3] * scale));
    if (!svg.getAttribute("xmlns")) svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    return new XMLSerializer().serializeToString(svg);
  };

  const pickImage = (f: File) => {
    setError("");
    const isSvg = f.type === "image/svg+xml" || f.name.toLowerCase().endsWith(".svg");
    if (isSvg) {
      void f.text().then((text) => {
        const fixed = fixSvg(text);
        if (fixed === null) return setError(t("iconPicker.imageError"));
        const url = URL.createObjectURL(new Blob([fixed], { type: "image/svg+xml" }));
        drawIcon(url, true, () => URL.revokeObjectURL(url));
      });
      return;
    }
    // Icône macOS : convertie en PNG par l'app, la vue web ne sait pas lire ce format
    if (f.name.toLowerCase().endsWith(".icns")) {
      void f
        .arrayBuffer()
        .then((bytes) => invoke<ArrayBuffer>("icns_to_png", new Uint8Array(bytes)))
        .then((png) => {
          const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
          drawIcon(url, true, () => URL.revokeObjectURL(url));
        })
        .catch(() => setError(t("iconPicker.imageError")));
      return;
    }
    const url = URL.createObjectURL(f);
    drawIcon(url, false, () => URL.revokeObjectURL(url));
  };

  return (
    <div className="icon-picker">
      <div className="picker-tabs" role="tablist">
        {(["emoji", "icons", "image"] as Tab[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {t(`iconPicker.${k}`)}
          </button>
        ))}
      </div>

      {tab === "emoji" && (
        <>
          <label className="search-box picker-search">
            <Search size={14} strokeWidth={1.75} />
            <input value={query} placeholder={t("iconPicker.search")} spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {!query && (
            <div className="group-tabs">
              {GROUPS.map((g) => (
                <button key={g} type="button" className={group === g ? "on" : ""} onClick={() => setGroup(g)}>
                  {t(`iconPicker.group_${g}`)}
                </button>
              ))}
            </div>
          )}
          <div className="emoji-grid">
            {shown.map(([emoji]) => (
              <button key={emoji} type="button" className={value === emoji ? "on" : ""} onClick={() => onChange(emoji)}>
                {emoji}
              </button>
            ))}
            {rows.length > 0 && shown.length === 0 && <p className="setting-hint">{t("iconPicker.none")}</p>}
          </div>
        </>
      )}

      {tab === "icons" && (
        <>
          <Swatches
            value={color}
            onChange={(c) => {
              setColor(c);
              if (value.startsWith("lucide:")) onChange(withColor(value.split(":")[1], c));
            }}
          />
          <div className="emoji-grid icon-grid">
            {Object.entries(FOLDER_ICONS).map(([name, Icon]) => (
              <button key={name} type="button" className={value.split(":")[1] === name && value.startsWith("lucide:") ? "on" : ""} title={name} onClick={() => onChange(withColor(name, color))}>
                <Icon className={color === null ? undefined : `pal-fg-${color}`} size={18} strokeWidth={1.75} />
              </button>
            ))}
          </div>
        </>
      )}

      {tab === "image" && (
        <div className="image-pick">
          <input
            ref={file}
            type="file"
            accept="image/*,.icns"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) pickImage(f);
              e.target.value = "";
            }}
          />
          <button type="button" className="button" onClick={() => file.current?.click()}>
            <ImagePlus size={14} strokeWidth={1.75} />
            {t("iconPicker.chooseImage")}
          </button>
          <p className="setting-hint">{t("iconPicker.imageHint")}</p>
          {error && <p className="error-text">{error}</p>}
        </div>
      )}
    </div>
  );
}
