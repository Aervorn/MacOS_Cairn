import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Folder as FolderIcon, FolderPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { errorText } from "aervorn-ui";
import { FOLDER_ICONS } from "./folderIcons";
import { IconPicker } from "./IconPicker";
import { createFolder, deleteFolder, updateFolder, type Folder } from "./links";

type Editing = { parentId: number | null; folder: Folder | null };

/** Icône choisie pour un dossier : un emoji, une icône (« lucide:Nom ») ou une image (adresse « data: »). */
export function IconGlyph({ icon, size = 15 }: { icon: string | null; size?: number }) {
  if (!icon) return <FolderIcon size={size} strokeWidth={1.75} />;
  if (icon.startsWith("lucide:")) {
    // « lucide:Nom » ou « lucide:Nom:3 » (couleur de la palette)
    const [, name, color] = icon.split(":");
    const Icon = FOLDER_ICONS[name] ?? FolderIcon;
    return <Icon className={color ? `pal-fg-${color}` : undefined} size={size} strokeWidth={1.75} />;
  }
  if (icon.startsWith("data:image/")) return <img className="folder-img" src={icon} alt="" />;
  return <span className="folder-emoji">{icon}</span>;
}

export function FolderGlyph({ folder }: { folder: Folder }) {
  return <IconGlyph icon={folder.icon} />;
}

/** Section « Dossiers » de la barre latérale : arborescence, création, renommage, suppression. */
export function FoldersNav({
  folders,
  selectedId,
  onSelect,
  onCreated,
  onChanged,
  onDeleted,
}: {
  folders: Folder[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** Dossier qui vient d'être créé */
  onCreated: (id: number) => void;
  onChanged: () => Promise<void>;
  onDeleted: (id: number) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<Folder | null>(null);

  const children = (parentId: number | null) => folders.filter((f) => f.parentId === parentId);
  const total = (f: Folder): number => f.count + children(f.id).reduce((n, c) => n + total(c), 0);

  const startCreate = (parentId: number | null) => {
    setEditing({ parentId, folder: null });
    setName("");
    setIcon("");
    setError("");
    if (parentId !== null) setOpen((s) => new Set(s).add(parentId));
  };
  const startEdit = (folder: Folder) => {
    setEditing({ parentId: folder.parentId, folder });
    setName(folder.name);
    setIcon(folder.icon ?? "");
    setError("");
  };

  const save = async () => {
    if (!editing) return;
    try {
      if (editing.folder) await updateFolder(editing.folder.id, name, icon || null);
      else onCreated((await createFolder(editing.parentId, name, icon || null)).id);
      setEditing(null);
      await onChanged();
    } catch (e) {
      setError(errorText(e) === "empty_name" ? t("folders.emptyName") : errorText(e));
    }
  };

  const remove = async (folder: Folder) => {
    setToDelete(null);
    try {
      await deleteFolder(folder.id);
      onDeleted(folder.id);
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const row = (f: Folder, depth: number) => {
    const kids = children(f.id);
    const expanded = open.has(f.id);
    return (
      <div key={f.id}>
        <div className="nav-row" style={{ paddingLeft: depth * 14 }}>
          <button
            className={`nav-chevron${kids.length === 0 ? " hidden" : ""}${expanded ? " open" : ""}`}
            tabIndex={-1}
            aria-label={expanded ? t("folders.collapse") : t("folders.expand")}
            onClick={() =>
              setOpen((s) => {
                const next = new Set(s);
                if (next.has(f.id)) next.delete(f.id);
                else next.add(f.id);
                return next;
              })
            }
          >
            <ChevronRight size={12} strokeWidth={2} />
          </button>
          <button className={`nav${selectedId === f.id ? " selected" : ""}`} data-folder-id={f.id} onClick={() => onSelect(f.id)}>
            <FolderGlyph folder={f} />
            <span className="nav-label">{f.name}</span>
            {total(f) > 0 && <span className="count">{total(f)}</span>}
          </button>
          <div className="nav-actions">
            <button className="icon-button act-move" title={t("folders.newSub")} onClick={() => startCreate(f.id)}>
              <FolderPlus size={13} strokeWidth={1.75} />
            </button>
            <button className="icon-button act-rename" title={t("folders.edit")} onClick={() => startEdit(f)}>
              <Pencil size={13} strokeWidth={1.75} />
            </button>
            <button className="icon-button act-delete" title={t("folders.delete")} onClick={() => setToDelete(f)}>
              <Trash2 size={13} strokeWidth={1.75} />
            </button>
          </div>
        </div>
        {expanded && kids.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  return (
    <>
      <div className="label-row">
        <h2 className="label">{t("nav.folders")}</h2>
        <button className="icon-button" title={t("folders.new")} onClick={() => startCreate(null)}>
          <Plus size={13} strokeWidth={2} />
        </button>
      </div>
      {children(null).map((f) => row(f, 0))}

      {editing && (
        <div className="backdrop" onClick={() => setEditing(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h3>{editing.folder ? t("folders.edit") : editing.parentId === null ? t("folders.new") : t("folders.newSub")}</h3>
            <label className="field">
              <span>{t("folders.name")}</span>
              <input className="text-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="field">
              <span>{t("folders.icon")}</span>
              <div className="icon-current">
                <span className="icon-preview">
                  <IconGlyph icon={icon || null} size={20} />
                </span>
                {icon && (
                  <button type="button" className="button" onClick={() => setIcon("")}>
                    {t("iconPicker.remove")}
                  </button>
                )}
              </div>
              <IconPicker value={icon} onChange={setIcon} />
            </div>
            {error && <p className="error-text">{error}</p>}
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setEditing(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit" disabled={!name.trim()}>
                {t("folders.save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <div className="backdrop" onClick={() => setToDelete(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("folders.deleteTitle")}</h3>
            <p>{t("folders.deleteText", { name: toDelete.name })}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setToDelete(null)}>
                {t("links.cancel")}
              </button>
              <button className="button danger" onClick={() => void remove(toDelete)}>
                {t("links.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
