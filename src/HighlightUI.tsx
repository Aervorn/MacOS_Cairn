import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Highlighter, MessageSquarePlus, Trash2, X } from "lucide-react";
import { useDraft } from "./drafts";
import { HL_COLORS, updateHighlight, type Highlight } from "./highlights";

const COLOR_NAMES: Record<number, string> = { 2: "yellow", 3: "green", 5: "blue", 8: "pink" };

/** Pastilles de couleur */
function Swatches({ current, onPick }: { current?: number; onPick: (color: number) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {HL_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          className={`hl-swatch hl-${c}${current === c ? " on" : ""}`}
          title={t(`highlights.colors.${COLOR_NAMES[c]}`)}
          onClick={() => onPick(c)}
        />
      ))}
    </>
  );
}

/** Position d'un menu flottant, gardé dans la fenêtre */
const place = (x: number, y: number, width: number) => ({
  left: Math.min(Math.max(8, x - width / 2), window.innerWidth - width - 8),
  top: Math.max(8, y),
});

/** Barre qui apparaît au-dessus d'une sélection : couleurs et « Annoter » */
export function SelectionBar({ x, y, onPick }: { x: number; y: number; onPick: (color: number | null) => void }) {
  const { t } = useTranslation();
  return (
    <div
      className="hl-bar"
      style={place(x, y - 46, 200)}
      // Le clic ne doit pas effacer la sélection avant d'être traité
      onMouseDown={(e) => e.preventDefault()}
    >
      <Swatches onPick={(c) => onPick(c)} />
      <span className="hl-sep" />
      <button type="button" className="hl-bar-note" title={t("highlights.annotate")} onClick={() => onPick(null)}>
        <MessageSquarePlus size={15} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Fenêtre d'un passage surligné : couleur, annotation, suppression */
export function HighlightEditor({
  highlight,
  x,
  y,
  focusNote,
  onSave,
  onDelete,
  onClose,
}: {
  highlight: Highlight;
  x: number;
  y: number;
  focusNote: boolean;
  onSave: (color: number, note: string | null) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState(highlight.note ?? "");
  const box = useRef<HTMLDivElement>(null);
  const noteRef = useRef(note);
  noteRef.current = note;

  useDraft(async () => {
    const n = note.trim();
    if (n !== (highlight.note ?? "")) await updateHighlight(highlight.id, highlight.color, n || null);
  });

  // Fermeture (clic à l'extérieur, Échap) : l'annotation modifiée est enregistrée
  useEffect(() => {
    const close = () => {
      const n = noteRef.current.trim();
      if (n !== (highlight.note ?? "")) onSave(highlight.color, n || null);
      onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Échap ferme seulement cette fenêtre, pas l'article
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [highlight, onSave, onClose]);

  return (
    <div ref={box} className="hl-editor" style={place(x, y + 8, 300)}>
      <div className="hl-editor-row">
        <Swatches current={highlight.color} onPick={(c) => onSave(c, note.trim() || null)} />
        <span className="hl-grow" />
        <button type="button" className="icon-button" title={t("highlights.delete")} onClick={onDelete}>
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
      </div>
      <textarea
        autoFocus={focusNote}
        value={note}
        rows={3}
        placeholder={t("highlights.notePlaceholder")}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSave(highlight.color, note.trim() || null);
            onClose();
          }
        }}
      />
      <div className="hl-editor-row end">
        <button
          type="button"
          className="button primary"
          onClick={() => {
            onSave(highlight.color, note.trim() || null);
            onClose();
          }}
        >
          {t("highlights.done")}
        </button>
      </div>
    </div>
  );
}

/** Panneau latéral : la liste des passages surlignés */
export function HighlightPanel({
  highlights,
  missing,
  onGo,
  onDelete,
  onClose,
}: {
  highlights: Highlight[];
  missing: Set<number>;
  onGo: (h: Highlight) => void;
  onDelete: (h: Highlight) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <aside className="hl-panel">
      <div className="hl-panel-head">
        <Highlighter size={15} strokeWidth={1.75} />
        <strong>{t("highlights.title")}</strong>
        <span className="muted">{highlights.length}</span>
        <span className="hl-grow" />
        <button type="button" className="icon-button" title={t("highlights.close")} onClick={onClose}>
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>
      {highlights.length === 0 ? (
        <p className="hl-empty">{t("highlights.empty")}</p>
      ) : (
        <ul className="hl-list">
          {highlights.map((h) => (
            <li key={h.id} className={`hl-item hl-${h.color}${missing.has(h.id) ? " missing" : ""}`}>
              <button type="button" className="hl-item-main" disabled={missing.has(h.id)} onClick={() => onGo(h)}>
                {h.page !== null && <span className="hl-item-page">{t("highlights.page", { page: h.page })}</span>}
                <q>{h.text}</q>
                {h.note && <span className="hl-item-note">{h.note}</span>}
                {missing.has(h.id) && (
                  <span className="chip status warning" title={t("highlights.missingTip")}>
                    {t("highlights.missing")}
                  </span>
                )}
              </button>
              <button type="button" className="icon-button hl-item-delete" title={t("highlights.delete")} onClick={() => onDelete(h)}>
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
