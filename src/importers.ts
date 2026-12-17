/** Un lien lu dans un fichier d'import, prêt à être envoyé à Cairn. */
export interface ImportItem {
  url: string;
  title?: string;
  note?: string;
  tags: string[];
  /** Dossiers du plus haut au plus profond */
  folder: string[];
  /** Date d'ajout, en secondes */
  addedAt?: number;
  image?: string;
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Fichier de signets au format « Netscape » : Raindrop, Chrome, Firefox, Safari, Pocket… */
export function parseBookmarksHtml(html: string): ImportItem[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const items: ImportItem[] = [];
  const walk = (list: Element, path: string[]) => {
    for (const dt of Array.from(list.children)) {
      if (dt.tagName !== "DT") continue;
      const heading = Array.from(dt.children).find((c) => c.tagName === "H3");
      if (heading) {
        const sub = Array.from(dt.children).find((c) => c.tagName === "DL") ?? (dt.nextElementSibling?.tagName === "DL" ? dt.nextElementSibling : undefined);
        if (sub) walk(sub, [...path, text(heading)]);
        continue;
      }
      const a = Array.from(dt.children).find((c) => c.tagName === "A");
      const href = a?.getAttribute("href");
      if (!a || !href) continue;
      const dd = dt.nextElementSibling?.tagName === "DD" ? dt.nextElementSibling : null;
      const added = Number(a.getAttribute("add_date"));
      items.push({
        url: href,
        title: text(a),
        note: text(dd) || a.getAttribute("note") || undefined,
        tags: (a.getAttribute("tags") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        folder: path.filter(Boolean),
        addedAt: Number.isFinite(added) && added > 0 ? added : undefined,
        image: a.getAttribute("data-cover") || undefined,
      });
    }
  };
  const root = doc.querySelector("dl");
  if (root) walk(root, []);
  return items;
}

/** CSV avec guillemets, séparateur « , » ou « ; » */
function parseCsv(input: string): string[][] {
  const first = input.split("\n", 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = input.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

/** Export CSV de Raindrop : colonnes url, title, note, folder, tags, created, cover… */
export function parseRaindropCsv(csv: string): ImportItem[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const [iUrl, iTitle, iNote, iFolder, iTags, iCreated, iCover] = ["url", "title", "note", "folder", "tags", "created", "cover"].map(col);
  if (iUrl < 0) return [];
  return rows.slice(1).flatMap((r) => {
    const url = (r[iUrl] ?? "").trim();
    if (!url) return [];
    const created = Date.parse(r[iCreated] ?? "");
    const folder = (r[iFolder] ?? "").trim();
    return [
      {
        url,
        title: (r[iTitle] ?? "").trim() || undefined,
        note: (r[iNote] ?? "").trim() || undefined,
        tags: (r[iTags] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        folder: folder ? folder.split(/\s*\/\s*/).filter(Boolean) : [],
        addedAt: Number.isFinite(created) ? Math.floor(created / 1000) : undefined,
        image: (r[iCover] ?? "").trim() || undefined,
      },
    ];
  });
}

/** Choisit l'analyse selon l'extension du fichier */
export function parseImport(fileName: string, content: string): ImportItem[] {
  return fileName.toLowerCase().endsWith(".csv") ? parseRaindropCsv(content) : parseBookmarksHtml(content);
}
