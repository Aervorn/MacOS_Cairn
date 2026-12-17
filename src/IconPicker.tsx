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

  // L'image choisie est recadrée au carré et réduite à 64 px : elle reste légère dans la base
  const pickImage = (f: File) => {
    setError("");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const size = 64;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      canvas.getContext("2d")?.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      onChange(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError(t("iconPicker.imageError"));
    };
    img.src = url;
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
            accept="image/*"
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
