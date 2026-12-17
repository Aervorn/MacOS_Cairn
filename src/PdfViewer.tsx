import { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { errorText, showToast } from "aervorn-ui";
import { HighlightEditor, HighlightPanel, SelectionBar } from "./HighlightUI";
import {
  addHighlight,
  anchorFromRange,
  applyHighlights,
  deleteHighlight,
  HL_DEFAULT,
  listHighlights,
  updateHighlight,
  type Anchor,
  type Highlight,
} from "./highlights";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// Les pages sont dessinées une par une, avec une courte pause entre deux, pour ne pas bloquer le défilement
let queue: Promise<unknown> = Promise.resolve();
function enqueue(job: () => Promise<void>, stale: () => boolean) {
  queue = queue
    .then(() => (stale() ? undefined : job()))
    .catch(() => undefined)
    .then(() => new Promise((r) => setTimeout(r, 16)));
}

/** Une page : sa hauteur est réservée tout de suite. Elle est dessinée quand elle approche de l'écran,
 *  conservée tant qu'elle reste proche (pas de nouveau dessin en revenant en arrière), puis libérée quand elle est loin. */
function PdfPage({
  doc,
  num,
  width,
  root,
  onLayer,
}: {
  doc: PDFDocumentProxy;
  num: number;
  width: number;
  root: HTMLElement | null;
  /** La couche de texte de la page est prête (ou retirée, avec null) : on y place les surlignages */
  onLayer: (num: number, layer: HTMLDivElement | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [pg, setPg] = useState<PDFPageProxy | null>(null);
  const done = useRef<number | null>(null);
  const [height, setHeight] = useState(Math.round(width * 1.4));
  const [near, setNear] = useState(false);
  const [keep, setKeep] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const nearIo = new IntersectionObserver((e) => setNear(e.some((x) => x.isIntersecting)), { root, rootMargin: "1500px 0px" });
    const keepIo = new IntersectionObserver((e) => setKeep(e.some((x) => x.isIntersecting)), { root, rootMargin: "5000px 0px" });
    nearIo.observe(el);
    keepIo.observe(el);
    return () => {
      nearIo.disconnect();
      keepIo.disconnect();
    };
  }, [root]);

  // Hauteur réelle de la page à cette largeur
  useEffect(() => {
    let cancelled = false;
    done.current = null;
    void doc.getPage(num).then((p) => {
      if (cancelled) return;
      setPg(p);
      const base = p.getViewport({ scale: 1 });
      setHeight(Math.round((base.height * width) / base.width));
    });
    return () => {
      cancelled = true;
    };
  }, [doc, num, width]);

  // La page est libérée quand elle est loin
  useEffect(() => {
    if (!keep) {
      done.current = null;
      onLayer(num, null);
    }
  }, [keep, num, onLayer]);

  useEffect(() => {
    const p = pg;
    if (!p || !near || !keep || done.current === width) return;
    let stale = false;
    let task: RenderTask | null = null;
    let text: TextLayer | null = null;
    enqueue(
      async () => {
        const el = canvas.current;
        const ctx = el?.getContext("2d");
        if (!el || !ctx) return;
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: width / base.width });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        el.width = Math.round(viewport.width * ratio);
        el.height = Math.round(viewport.height * ratio);
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, el.width, el.height);
        task = p.render({
          canvas: el,
          canvasContext: ctx,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        });
        await task.promise;
        // Couche de texte invisible, posée sur le dessin : elle permet de sélectionner et de surligner
        const div = layer.current;
        if (div && !stale) {
          div.replaceChildren();
          div.style.setProperty("--total-scale-factor", String(viewport.scale));
          text = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: div, viewport });
          await text.render().catch(() => undefined);
          if (!stale) onLayer(num, div);
        }
        done.current = width;
      },
      () => stale,
    );
    return () => {
      stale = true;
      task?.cancel();
      text?.cancel();
    };
  }, [pg, near, keep, width, num, onLayer]);

  return (
    <div ref={box} className="pdf-page" data-page={num} style={{ width, height }}>
      {keep && <canvas ref={canvas} style={{ width, height }} />}
      {keep && <div ref={layer} className="textLayer" data-page={num} />}
    </div>
  );
}

/** Lecteur PDF : toutes les pages à la suite, à la largeur de la zone. */
export function PdfViewer({ src, linkId }: { src: string; linkId: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [width, setWidth] = useState(0);

  // ---------- Surlignages ----------
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [missing, setMissing] = useState<Set<number>>(new Set());
  const [panel, setPanel] = useState(false);
  const [bar, setBar] = useState<{ x: number; y: number; anchor: Anchor; page: number } | null>(null);
  const [editing, setEditing] = useState<{ id: number; x: number; y: number; focusNote: boolean } | null>(null);
  const layers = useRef(new Map<number, HTMLDivElement>());
  const missingByPage = useRef(new Map<number, Set<number>>());
  const current = useRef(highlights);
  current.current = highlights;

  useEffect(() => {
    void listHighlights(linkId).then(setHighlights, () => undefined);
  }, [linkId]);

  // Bouton « Surlignages » de l'en-tête
  useEffect(() => {
    const toggle = () => setPanel((v) => !v);
    window.addEventListener("toggle-highlights", toggle);
    return () => window.removeEventListener("toggle-highlights", toggle);
  }, []);

  /** Place les surlignages d'une page dessinée. Une page jamais dessinée ne compte pas ses passages comme introuvables. */
  const paint = useCallback((num: number) => {
    const div = layers.current.get(num);
    if (!div) return;
    missingByPage.current.set(num, applyHighlights(div, current.current.filter((h) => h.page === num)));
    setMissing(new Set([...missingByPage.current.values()].flatMap((s) => [...s])));
  }, []);

  const onLayer = useCallback(
    (num: number, div: HTMLDivElement | null) => {
      if (div) {
        layers.current.set(num, div);
        paint(num);
      } else {
        layers.current.delete(num);
      }
    },
    [paint],
  );

  useEffect(() => {
    for (const num of layers.current.keys()) paint(num);
  }, [highlights, paint]);

  const onMouseUp = () =>
    window.setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setBar(null);
      const range = sel.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const div = (node instanceof Element ? node : node.parentElement)?.closest<HTMLDivElement>(".textLayer");
      // Un passage tient sur une seule page
      const anchor = div ? anchorFromRange(div, range) : null;
      if (!div || !anchor) return setBar(null);
      const r = range.getBoundingClientRect();
      setEditing(null);
      setBar({ x: r.left + r.width / 2, y: r.top, anchor, page: Number(div.dataset.page) });
    }, 0);

  const onClick = (e: React.MouseEvent) => {
    const mark = (e.target as HTMLElement).closest<HTMLElement>("mark.hl");
    if (!mark || !window.getSelection()?.isCollapsed) return;
    const r = mark.getBoundingClientRect();
    setBar(null);
    setEditing({ id: Number(mark.dataset.hl), x: r.left + r.width / 2, y: r.bottom, focusNote: false });
  };

  const create = async (color: number | null) => {
    if (!bar) return;
    const { x, y, anchor, page } = bar;
    setBar(null);
    try {
      const h = await addHighlight(linkId, anchor, color ?? HL_DEFAULT, null, page);
      window.getSelection()?.removeAllRanges();
      setHighlights((prev) => [...prev, h].sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.start - b.start));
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

  /** Va à la page du passage, attend qu'elle soit dessinée, puis le met en évidence */
  const goTo = (h: Highlight) => {
    const el = host.current?.querySelector<HTMLElement>(`.pdf-page[data-page="${h.page}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    let tries = 0;
    const look = () => {
      const marks = host.current?.querySelectorAll<HTMLElement>(`mark[data-hl="${h.id}"]`);
      if (marks?.length) {
        marks[0].scrollIntoView({ block: "center", behavior: "smooth" });
        marks.forEach((m) => m.classList.add("flash"));
        window.setTimeout(() => marks.forEach((m) => m.classList.remove("flash")), 1400);
      } else if (tries++ < 30) {
        window.setTimeout(look, 100);
      }
    };
    look();
  };

  const closeEditor = useCallback(() => setEditing(null), []);
  const edited = editing ? highlights.find((h) => h.id === editing.id) : undefined;

  useEffect(() => {
    let task: ReturnType<typeof pdfjs.getDocument> | null = null;
    let cancelled = false;
    fetch(src)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        if (cancelled) return null;
        task = pdfjs.getDocument({ data: new Uint8Array(buf) });
        return task.promise;
      })
      .then((d) => {
        if (d && !cancelled) setDoc(d);
      })
      .catch((e) => showToast(errorText(e)));
    return () => {
      cancelled = true;
      void task?.destroy();
      setDoc(null);
    };
  }, [src]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // Largeur utile (sans les marges intérieures : le panneau des surlignages en ajoute une à droite)
    const measure = () => {
      const cs = getComputedStyle(el);
      setWidth(Math.max(200, Math.min(1000, el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={host}
      className={`pdf-pages${panel ? " with-panel" : ""}`}
      onMouseUp={onMouseUp}
      onClick={onClick}
      onScroll={() => {
        setBar(null);
        setEditing(null);
      }}
    >
      {doc &&
        width > 0 &&
        Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} num={i + 1} width={width} root={host.current} onLayer={onLayer} />)}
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
    </div>
  );
}
