import { invoke } from "@tauri-apps/api/core";

export type Highlight = {
  id: number;
  linkId: number;
  text: string;
  prefix: string;
  suffix: string;
  start: number;
  color: number;
  note: string | null;
  createdAt: number;
  /** Page du PDF (à partir de 1) ; null pour un article archivé */
  page: number | null;
};

/** Couleurs proposées : numéros de la palette (jaune, vert, bleu, rose) */
export const HL_COLORS = [2, 3, 5, 8] as const;
export const HL_DEFAULT = 2;

/** Passage sélectionné, prêt à être enregistré */
export type Anchor = { text: string; prefix: string; suffix: string; start: number };

const CONTEXT = 32;

export const listHighlights = (linkId: number) => invoke<Highlight[]>("list_highlights", { linkId });
export const addHighlight = (linkId: number, a: Anchor, color: number, note: string | null = null, page: number | null = null) =>
  invoke<Highlight>("add_highlight", { linkId, ...a, color, note, page });
export const updateHighlight = (id: number, color: number, note: string | null) => invoke<Highlight>("update_highlight", { id, color, note });
export const deleteHighlight = (id: number) => invoke<void>("delete_highlight", { id });

function textNodes(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  return nodes;
}

/** Texte complet de l'article, tel que les positions sont comptées */
const fullText = (root: Node) => textNodes(root).map((n) => n.data).join("");

/** Transforme la sélection en ancre (position + contexte). `null` si elle sort de l'article ou ne contient que des espaces. */
export function anchorFromRange(root: HTMLElement, range: Range): Anchor | null {
  if (!root.contains(range.commonAncestorContainer)) return null;
  const before = document.createRange();
  before.setStart(root, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const raw = range.toString();
  const lead = raw.length - raw.trimStart().length;
  const text = raw.trim();
  if (!text) return null;
  const start = before.toString().length + lead;
  const all = fullText(root);
  return { text, start, prefix: all.slice(Math.max(0, start - CONTEXT), start), suffix: all.slice(start + text.length, start + text.length + CONTEXT) };
}

/** Nombre de caractères identiques en tête de a et de b (ou en fin, avec `fromEnd`) */
function overlap(a: string, b: string, fromEnd: boolean): number {
  let n = 0;
  while (n < a.length && n < b.length) {
    const x = fromEnd ? a[a.length - 1 - n] : a[n];
    const y = fromEnd ? b[b.length - 1 - n] : b[n];
    if (x !== y) break;
    n++;
  }
  return n;
}

/** Retrouve un passage dans le texte : à sa position si elle n'a pas bougé, sinon l'occurrence dont le contexte correspond le mieux */
function locate(all: string, h: Highlight): number | null {
  if (all.substr(h.start, h.text.length) === h.text) return h.start;
  let best: number | null = null;
  let bestScore = -1;
  for (let i = all.indexOf(h.text); i !== -1; i = all.indexOf(h.text, i + 1)) {
    const score =
      overlap(all.slice(Math.max(0, i - CONTEXT), i), h.prefix, true) +
      overlap(all.slice(i + h.text.length, i + h.text.length + CONTEXT), h.suffix, false) -
      Math.abs(i - h.start) / 1e6;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** Entoure les caractères [start, end[ de l'article par des <mark>, nœud de texte par nœud de texte */
function wrap(root: HTMLElement, start: number, end: number, h: Highlight) {
  let pos = 0;
  for (const node of textNodes(root)) {
    const len = node.data.length;
    const from = Math.max(start, pos);
    const to = Math.min(end, pos + len);
    pos += len;
    if (from >= to) continue;
    let target = node;
    if (from - (pos - len) > 0) target = target.splitText(from - (pos - len));
    if (to - from < target.data.length) target.splitText(to - from);
    if (!target.data.trim()) continue; // espaces entre deux blocs : rien à colorer
    const mark = document.createElement("mark");
    mark.className = `hl hl-${h.color}${h.note ? " has-note" : ""}`;
    mark.dataset.hl = String(h.id);
    if (h.note) mark.title = h.note;
    target.parentNode?.insertBefore(mark, target);
    mark.appendChild(target);
    if (pos >= end) break;
  }
}

/** Retire tous les surlignages affichés */
function clear(root: HTMLElement) {
  root.querySelectorAll("mark.hl").forEach((m) => m.replaceWith(...Array.from(m.childNodes)));
  root.normalize();
}

/** Affiche les surlignages dans l'article. Renvoie les numéros des passages introuvables. */
export function applyHighlights(root: HTMLElement, highlights: Highlight[]): Set<number> {
  clear(root);
  const all = fullText(root);
  const missing = new Set<number>();
  const placed = highlights
    .map((h) => ({ h, at: locate(all, h) }))
    .filter(({ h, at }) => {
      if (at === null) missing.add(h.id);
      return at !== null;
    })
    .sort((a, b) => (b.at as number) - (a.at as number)); // de la fin vers le début : les positions restent valables
  for (const { h, at } of placed) wrap(root, at as number, (at as number) + h.text.length, h);
  return missing;
}

/** HTML de l'article avec ses surlignages, pour l'export */
export function highlightedHtml(html: string, highlights: Highlight[]): string {
  // Document à part : les images de l'article ne sont pas chargées
  const body = new DOMParser().parseFromString(html, "text/html").body;
  applyHighlights(body, highlights);
  return body.innerHTML;
}
