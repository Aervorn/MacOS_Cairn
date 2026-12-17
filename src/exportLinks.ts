import { invoke } from "@tauri-apps/api/core";
import type { Folder, Link } from "./links";

export type ExportFormat = "html" | "csv";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Chemin d'un dossier, du plus haut au plus profond */
function folderPath(id: number, byId: Map<number, Folder>): string[] {
  const path: string[] = [];
  for (let f = byId.get(id); f; f = f.parentId === null ? undefined : byId.get(f.parentId)) path.unshift(f.name);
  return path;
}

/** Signets au format Netscape (HTML) : lu par Raindrop, les navigateurs et la plupart des gestionnaires de liens. */
function toHtml(links: Link[], folders: Folder[]): string {
  const children = (parent: number | null) => folders.filter((f) => f.parentId === parent);
  const anchor = (l: Link) => {
    const tags = l.tags.length ? ` TAGS="${escapeHtml(l.tags.join(","))}"` : "";
    const cover = l.image ? ` DATA-COVER="${escapeHtml(l.image)}"` : "";
    const note = l.note ? `\n<DD>${escapeHtml(l.note)}` : "";
    return `<DT><A HREF="${escapeHtml(l.url)}" ADD_DATE="${l.addedAt}"${tags}${cover}>${escapeHtml(l.title)}</A>${note}`;
  };
  const block = (parent: number | null, depth: number): string[] => {
    const pad = "    ".repeat(depth);
    const lines: string[] = [];
    for (const f of children(parent)) {
      lines.push(`${pad}<DT><H3>${escapeHtml(f.name)}</H3>`, `${pad}<DL><p>`, ...block(f.id, depth + 1), `${pad}</DL><p>`);
    }
    for (const l of links.filter((x) => x.folderId === parent)) lines.push(pad + anchor(l));
    return lines;
  };
  return [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Cairn</TITLE>",
    "<H1>Cairn</H1>",
    "<DL><p>",
    ...block(null, 1),
    "</DL><p>",
    "",
  ].join("\n");
}

/** Même colonnes que l'export CSV de Raindrop : on peut le réimporter dans Cairn ou dans Raindrop. */
function toCsv(links: Link[], folders: Folder[]): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = links.map((l, i) =>
    [
      i + 1,
      l.title,
      l.note ?? "",
      "",
      l.url,
      l.folderId === null ? "" : folderPath(l.folderId, byId).join(" / "),
      l.tags.join(", "),
      new Date(l.addedAt * 1000).toISOString(),
      l.image ?? "",
      "",
      "false",
    ]
      .map(cell)
      .join(","),
  );
  return ["id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite", ...rows].join("\n") + "\n";
}

/** Tous les liens (hors corbeille), dans le format demandé. */
export async function buildExport(format: ExportFormat): Promise<{ text: string; count: number }> {
  const [links, folders] = await Promise.all([invoke<Link[]>("list_links", { view: "library" }), invoke<Folder[]>("list_folders")]);
  return { text: format === "html" ? toHtml(links, folders) : toCsv(links, folders), count: links.length };
}
