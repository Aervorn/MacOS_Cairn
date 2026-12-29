import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { errorText, showToast } from "aervorn-ui";
import { NoteBox } from "./NoteBox";
import { LiveView } from "./LiveView";
import { FileViewer } from "./FileViewer";
import { HighlightEditor, HighlightPanel, SelectionBar } from "./HighlightUI";
import {
  addHighlight,
  anchorFromRange,
  applyHighlights,
  deleteHighlight,
  listHighlights,
  updateHighlight,
  HL_DEFAULT,
  type Anchor,
  type Highlight,
} from "./highlights";
import {
  archiveErrorText,
  archiveLink,
  archiveStatus,
  getArchive,
  getFile,
  getSetting,
  openUrl,
  READER_WIDTHS,
  type Archive,
  type FileInfo,
  type ArchiveStatus,
  type Link,
} from "./links";

/** Lecture d'une page archivée, dans l'app. Les liens du texte s'ouvrent dans le navigateur par défaut. */
export function ReaderScreen({ link }: { link: Link }) {
  const { t, i18n } = useTranslation();
  const [archive, setArchive] = useState<Archive | null>(null);
  const [file, setFile] = useState<FileInfo | null>(null);
  const [status, setStatus] = useState<ArchiveStatus>({ archiving: false, error: null });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [maxWidth, setMaxWidth] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [missing, setMissing] = useState<Set<number>>(new Set());
  const [panel, setPanel] = useState(false);
  const [bar, setBar] = useState<{ x: number; y: number; anchor: Anchor } | null>(null);
  const [editing, setEditing] = useState<{ id: number; x: number; y: number; focusNote: boolean } | null>(null);

  useEffect(() => {
    void getSetting("reader_width").then((v) => setMaxWidth(READER_WIDTHS[v ?? "full"] ?? null), () => undefined);
  }, []);

  const load = useCallback(async () => {
    try {
      const [a, s, f, h] = await Promise.all([getArchive(link.id), archiveStatus(link.id), getFile(link.id), listHighlights(link.id)]);
      setArchive(a);
      setFile(f);
      setStatus(s);
      setHighlights(h);
    } catch (e) {
      setError(errorText(e));
    }
    setLoaded(true);
  }, [link.id]);

  useEffect(() => {
    void load();
    // L'archivage tourne en arrière-plan : la page apparaît dès qu'il se termine
    const un = listen("links-changed", () => void load());
    return () => {
      void un.then((f) => f());
    };
  }, [load]);

  // Les surlignages sont replacés dans l'article à chaque changement (et après un nouvel archivage)
  const contentHtml = archive?.contentHtml;
  useLayoutEffect(() => {
    if (body.current) setMissing(applyHighlights(body.current, highlights));
  }, [highlights, contentHtml]);

  // Bouton « Surlignages » de l'en-tête
  useEffect(() => {
    const toggle = () => setPanel((v) => !v);
    window.addEventListener("toggle-highlights", toggle);
    return () => window.removeEventListener("toggle-highlights", toggle);
  }, []);

  // La barre de sélection disparaît quand on fait défiler ou que la sélection est vide
  useEffect(() => {
    const onScroll = () => {
      setBar(null);
      setEditing(null);
    };
    const onSelection = () => {
      if (window.getSelection()?.isCollapsed) setBar(null);
    };
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("selectionchange", onSelection);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, []);

  const onMouseUp = () =>
    window.setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !body.current) return setBar(null);
      const range = sel.getRangeAt(0);
      const anchor = anchorFromRange(body.current, range);
      if (!anchor) return setBar(null);
      const r = range.getBoundingClientRect();
      setEditing(null);
      setBar({ x: r.left + r.width / 2, y: r.top, anchor });
    }, 0);

  const create = async (color: number | null) => {
    if (!bar) return;
    const { x, y, anchor } = bar;
    setBar(null);
    try {
      const h = await addHighlight(link.id, anchor, color ?? HL_DEFAULT);
      window.getSelection()?.removeAllRanges();
      setHighlights((prev) => [...prev, h].sort((a, b) => a.start - b.start));
      // « Annoter » : la fenêtre s'ouvre tout de suite, prête à écrire
      if (color === null) setEditing({ id: h.id, x, y: y + 20, focusNote: true });
    } catch (e) {
      showToast(errorText(e));
    }
  };

  const save = useCallback(async (id: number, color: number, note: string | null) => {
    try {
      const h = await updateHighlight(id, color, note);
      setHighlights((prev) => prev.map((x) => (x.id === id ? h : x)));
    } catch (e) {
      showToast(errorText(e));
    }
  }, []);

  const remove = async (id: number) => {
    setEditing(null);
    try {
      await deleteHighlight(id);
      setHighlights((prev) => prev.filter((x) => x.id !== id));
    } catch (e) {
      showToast(errorText(e));
    }
  };

  const goTo = (h: Highlight) => {
    const marks = body.current?.querySelectorAll<HTMLElement>(`mark[data-hl="${h.id}"]`);
    if (!marks?.length) return;
    marks[0].scrollIntoView({ block: "center", behavior: "smooth" });
    marks.forEach((m) => m.classList.add("flash"));
    window.setTimeout(() => marks.forEach((m) => m.classList.remove("flash")), 1400);
  };

  const closeEditor = useCallback(() => setEditing(null), []);
  const edited = editing ? highlights.find((h) => h.id === editing.id) : undefined;

  const startArchive = async () => {
    setError("");
    setStatus({ archiving: true, error: null });
    try {
      await archiveLink(link.id);
    } catch (e) {
      setStatus({ archiving: false, error: null });
      setError(errorText(e));
    }
  };

  const onContentClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) {
      // Clic sur un passage surligné (sans sélectionner) : sa fenêtre s'ouvre
      const mark = (e.target as HTMLElement).closest<HTMLElement>("mark.hl");
      if (mark && window.getSelection()?.isCollapsed) {
        const r = mark.getBoundingClientRect();
        setBar(null);
        setEditing({ id: Number(mark.dataset.hl), x: r.left + r.width / 2, y: r.bottom, focusNote: false });
      }
      return;
    }
    e.preventDefault();
    const href = a.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(href)) void openUrl(href).catch((err) => showToast(errorText(err)));
  };

  if (!loaded) return null;

  // Lien vers un fichier (PDF, image, vidéo, audio) : on l'affiche directement
  if (file) return <FileViewer key={link.id} link={link} file={file} status={status} />;

  // Pas de version archivée : on charge la vraie page du site, directement dans Cairn
  if (!archive) {
    return (
      <div className="live-wrap">
        {status.archiving && (
          <div className="progress" role="progressbar" aria-busy="true" aria-label={t("reader.archiving")}>
            <span />
          </div>
        )}
        <LiveView url={link.url} />
      </div>
    );
  }

  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(archive.archivedAt * 1000),
  );

  return (
    <article className={`reader${panel ? " with-panel" : ""}`} style={maxWidth ? { maxWidth } : undefined}>
      {status.archiving && (
        <div className="progress" role="progressbar" aria-busy="true" aria-label={t("reader.archiving")}>
          <span />
        </div>
      )}
      {!status.archiving && status.error && <p className="error-text">{archiveErrorText(t, status.error)}</p>}
      {link.image && (
        <img className="reader-cover" src={link.image} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
      )}
      <h1>{archive.title || link.title}</h1>
      <p className="reader-meta">
        {[archive.byline, link.domain, t("reader.archivedOn", { date })].filter(Boolean).join(" · ")}
      </p>
      <NoteBox link={link} />
      <div ref={body} className="reader-body" onClick={onContentClick} onMouseUp={onMouseUp} dangerouslySetInnerHTML={{ __html: archive.contentHtml }} />
      {bar && <SelectionBar x={bar.x} y={bar.y} onPick={(c) => void create(c)} />}
      {editing && edited && (
        <HighlightEditor
          key={edited.id}
          highlight={edited}
          x={editing.x}
          y={editing.y}
          focusNote={editing.focusNote}
          onSave={(color, note) => void save(edited.id, color, note)}
          onDelete={() => void remove(edited.id)}
          onClose={closeEditor}
        />
      )}
      {panel && (
        <HighlightPanel
          highlights={highlights}
          missing={missing}
          onGo={goTo}
          onDelete={(h) => void remove(h.id)}
          onClose={() => setPanel(false)}
        />
      )}
    </article>
  );
}
