import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ArchiveX, Download, Eye, EyeOff, FolderInput, RotateCcw, Tag as TagIcon, Trash2, X } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";
import { FolderGlyph } from "./FoldersNav";
import { ask } from "@tauri-apps/plugin-dialog";
import { archiveLinks, deleteArchives, deleteLink, purgeLink, restoreLink, setInbox, setLinkFolder, setLinkTags, setRead, type Folder, type Link, type Tag } from "./links";

type Dialog = "move" | "tags" | "purge" | null;

/** Barre d'actions groupées : s'affiche en bas de la liste dès qu'au moins un lien est sélectionné. */
export function BulkBar({
  selected,
  total,
  inTrash,
  folders,
  tags,
  onClear,
  onSelectAll,
  onChanged,
}: {
  selected: Link[];
  total: number;
  inTrash: boolean;
  folders: Folder[];
  tags: Tag[];
  onClear: () => void;
  onSelectAll: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [names, setNames] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const count = selected.length;

  const run = async (task: () => Promise<unknown>, message?: string) => {
    try {
      await task();
      await onChanged();
      if (message) showToast(message);
    } catch (e) {
      showToast(errorText(e));
    }
  };

  const flat = (parentId: number | null, depth: number): { folder: Folder; depth: number }[] =>
    folders.filter((f) => f.parentId === parentId).flatMap((f) => [{ folder: f, depth }, ...flat(f.id, depth + 1)]);

  const parse = (raw: string) => raw.split(",").map((x) => x.trim().replace(/^#+/, "").trim()).filter(Boolean);
  const addNames = (raw: string) => {
    setNames((cur) => {
      const next = [...cur];
      for (const n of parse(raw)) if (!next.some((x) => x.toLowerCase() === n.toLowerCase())) next.push(n);
      return next;
    });
    setInput("");
  };
  const saveTags = async () => {
    const all = [...names];
    for (const n of parse(input)) if (!all.some((x) => x.toLowerCase() === n.toLowerCase())) all.push(n);
    setDialog(null);
    if (all.length === 0) return;
    await run(
      () =>
        Promise.all(
          selected.map((l) => {
            const merged = [...l.tags];
            for (const n of all) if (!merged.some((x) => x.toLowerCase() === n.toLowerCase())) merged.push(n);
            return setLinkTags(l.id, merged);
          }),
        ),
      t("bulk.tagged", { count }),
    );
    onClear();
  };
  const moveTo = async (folderId: number | null) => {
    setDialog(null);
    const name = folders.find((f) => f.id === folderId)?.name ?? t("links.noFolder");
    await run(() => Promise.all(selected.map((l) => setLinkFolder(l.id, folderId))), t("bulk.moved", { count, name }));
    onClear();
  };

  return (
    <>
      <div className="bulk-bar">
        <span className="bulk-count">{t("bulk.selected", { count })}</span>
        {count < total && (
          <button className="button" onClick={onSelectAll}>
            {t("bulk.selectAll")}
          </button>
        )}
        <span className="bulk-sep" />
        {inTrash ? (
          <>
            <button className="button" onClick={() => void run(() => Promise.all(selected.map((l) => restoreLink(l.id))), t("bulk.restored", { count })).then(onClear)}>
              <RotateCcw size={14} strokeWidth={1.75} /> {t("links.restore")}
            </button>
            <button className="button danger" onClick={() => setDialog("purge")}>
              <Trash2 size={14} strokeWidth={1.75} /> {t("links.deleteForever")}
            </button>
          </>
        ) : (
          <>
            <button className="button" onClick={() => setDialog("move")}>
              <FolderInput size={14} strokeWidth={1.75} /> {t("bulk.move")}
            </button>
            <button
              className="button"
              onClick={() => {
                setNames([]);
                setInput("");
                setDialog("tags");
              }}
            >
              <TagIcon size={14} strokeWidth={1.75} /> {t("bulk.tags")}
            </button>
            <button className="button" onClick={() => void run(() => Promise.all(selected.map((l) => setInbox(l.id, false))), t("bulk.sorted", { count })).then(onClear)}>
              <Archive size={14} strokeWidth={1.75} /> {t("bulk.sort")}
            </button>
            <button
              className="button"
              onClick={() => {
                const unread = selected.every((l) => l.read);
                void run(() => setRead(selected.map((l) => l.id), !unread), t(unread ? "bulk.markedUnread" : "bulk.markedRead", { count })).then(onClear);
              }}
            >
              {selected.every((l) => l.read) ? <EyeOff size={14} strokeWidth={1.75} /> : <Eye size={14} strokeWidth={1.75} />}{" "}
              {t(selected.every((l) => l.read) ? "bulk.markUnread" : "bulk.markRead")}
            </button>
            <button className="button" onClick={() => void run(() => archiveLinks(selected.map((l) => l.id)), t("bulk.archiving", { count })).then(onClear)}>
              <Download size={14} strokeWidth={1.75} /> {t("bulk.archive")}
            </button>
            {selected.some((l) => l.archived) && (
              <button
                className="button"
                onClick={() =>
                  void ask(t("archive.confirmText", { count }), { title: t("archive.confirmTitle"), kind: "warning" }).then((ok) =>
                    ok ? run(() => deleteArchives(selected.filter((l) => l.archived).map((l) => l.id)), t("bulk.archiveDeleted", { count })).then(onClear) : undefined,
                  )
                }
              >
                <ArchiveX size={14} strokeWidth={1.75} /> {t("archive.delete")}
              </button>
            )}
            <button className="button danger" onClick={() => void run(() => Promise.all(selected.map((l) => deleteLink(l.id))), t("bulk.trashed", { count })).then(onClear)}>
              <Trash2 size={14} strokeWidth={1.75} /> {t("links.delete")}
            </button>
          </>
        )}
        <span className="bulk-sep" />
        <button className="icon-button" title={t("bulk.clear")} onClick={onClear}>
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>

      {dialog === "move" && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("bulk.moveTitle", { count })}</h3>
            <div className="folder-picker">
              <button className="picker-row" onClick={() => void moveTo(null)}>
                {t("links.noFolder")}
              </button>
              {flat(null, 0).map(({ folder, depth }) => (
                <button key={folder.id} className="picker-row" style={{ paddingLeft: 10 + depth * 16 }} onClick={() => void moveTo(folder.id)}>
                  <FolderGlyph folder={folder} /> {folder.name}
                </button>
              ))}
            </div>
            {folders.length === 0 && <p className="setting-hint">{t("links.noFolderYet")}</p>}
            <div className="dialog-actions">
              <button className="button" onClick={() => setDialog(null)}>
                {t("links.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {dialog === "tags" && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void saveTags();
            }}
          >
            <h3>{t("bulk.tagsTitle", { count })}</h3>
            <div className="tag-editor">
              {names.map((name) => (
                <span key={name} className="chip tag">
                  #{name}
                  <button type="button" aria-label={t("links.removeTag")} onClick={() => setNames((cur) => cur.filter((x) => x !== name))}>
                    <X size={11} strokeWidth={2} />
                  </button>
                </span>
              ))}
              <input
                autoFocus
                value={input}
                placeholder={t("links.tagPlaceholder")}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.includes(",")) addNames(v);
                  else setInput(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && input.trim()) {
                    e.preventDefault();
                    addNames(input);
                  }
                  if (e.key === "Backspace" && !input) setNames((cur) => cur.slice(0, -1));
                }}
              />
            </div>
            {tags.filter((x) => !names.some((d) => d.toLowerCase() === x.name.toLowerCase())).length > 0 && (
              <div className="tag-suggestions">
                {tags
                  .filter((x) => !names.some((d) => d.toLowerCase() === x.name.toLowerCase()))
                  .map((x) => (
                    <button key={x.id} type="button" className="chip tag" onClick={() => addNames(x.name)}>
                      #{x.name}
                    </button>
                  ))}
              </div>
            )}
            <p className="setting-hint">{t("bulk.tagsHint")}</p>
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setDialog(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit">
                {t("bulk.addTags")}
              </button>
            </div>
          </form>
        </div>
      )}

      {dialog === "purge" && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("bulk.purgeTitle", { count })}</h3>
            <p>{t("bulk.purgeText", { count })}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setDialog(null)}>
                {t("links.cancel")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  setDialog(null);
                  void run(() => Promise.all(selected.map((l) => purgeLink(l.id))), t("bulk.purged", { count })).then(onClear);
                }}
              >
                {t("links.deleteForever")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
