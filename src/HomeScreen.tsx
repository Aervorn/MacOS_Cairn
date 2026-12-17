import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";
import { addLink, isLocal, storageStats, type Counts, type Folder, type Link, type Storage, type Tag } from "./links";

const ROWS = 2; // lignes de cartes par section
const MIN_CARD = 200; // largeur minimale d'une carte (identique au CSS)
const GAP = 14;
const tileOf = (domain: string) => [...domain].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8;

/** Taille lisible (Ko, Mo, Go) */
function size(bytes: number) {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} Go`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} Mo`;
  return `${Math.max(0, Math.round(bytes / 1024))} Ko`;
}

/** Écran d'accueil : ajout rapide, liens à lire, derniers ajouts et statistiques. */
export function HomeScreen({
  links,
  counts,
  folders,
  tags,
  onOpen,
  onInbox,
  onLibrary,
  onChange,
}: {
  /** Tous les liens (hors corbeille) */
  links: Link[];
  counts: Counts;
  folders: Folder[];
  tags: Tag[];
  onOpen: (link: Link) => void;
  onInbox: () => void;
  onLibrary: () => void;
  onChange: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState("");
  const [storage, setStorage] = useState<Storage | null>(null);
  // Nombre de cartes par ligne selon la largeur disponible : chaque section tient sur ROWS lignes
  const root = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setColumns(Math.max(1, Math.floor((el.clientWidth + GAP) / (MIN_CARD + GAP))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shown = columns * ROWS;

  useEffect(() => {
    void storageStats().then(setStorage, () => undefined);
  }, [links]);

  const submit = async (raw: string) => {
    try {
      const res = await addLink(raw, null);
      setDraft("");
      showToast(t(res.restored ? "links.restoredFromTrash" : res.duplicate ? "links.duplicate" : "links.added"));
      await onChange();
    } catch (e) {
      showToast(errorText(e));
    }
  };

  const byDate = useMemo(() => [...links].sort((a, b) => b.addedAt - a.addedAt || b.id - a.id), [links]);
  const toRead = useMemo(() => byDate.filter((l) => l.inbox && !l.read), [byDate]);
  const toReadCount = toRead.length;
  const recent = byDate.slice(0, shown);

  const stats = useMemo(() => {
    const perSite = new Map<string, number>();
    for (const l of links) {
      const site = isLocal(l) ? t("links.localFile") : l.domain;
      perSite.set(site, (perSite.get(site) ?? 0) + 1);
    }
    const top = [...perSite.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      archived: links.filter((l) => l.archived).length,
      unread: links.filter((l) => !l.read).length,
      top,
    };
  }, [links, t]);

  const date = (ts: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" }).format(new Date(ts * 1000));

  const card = (link: Link) => (
    <li key={link.id}>
      <button className="home-card" onClick={() => onOpen(link)}>
        <span className={`home-cover tile-${tileOf(link.domain)}`}>
          <span className="home-letter">{link.domain.slice(0, 1).toUpperCase()}</span>
          {link.image && <img src={link.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />}
        </span>
        <span className="home-text">
          <span className="home-title">{link.title}</span>
          <span className="home-meta">
            {isLocal(link) ? t("links.localFile") : link.domain} · {date(link.addedAt)}
          </span>
        </span>
      </button>
    </li>
  );

  const tiles: { label: string; value: number }[] = [
    { label: t("home.statLinks"), value: counts.all },
    { label: t("home.statInbox"), value: counts.inbox },
    { label: t("home.statUnread"), value: stats.unread },
    { label: t("home.statArchived"), value: stats.archived },
    { label: t("home.statFolders"), value: folders.length },
    { label: t("home.statTags"), value: tags.length },
    { label: t("home.statTrash"), value: counts.trash },
  ];
  const topMax = stats.top[0]?.[1] ?? 1;

  return (
    <div className="home" ref={root}>
      <form
        className="add-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) void submit(draft);
        }}
      >
        <Plus size={15} strokeWidth={1.75} />
        <input value={draft} placeholder={t("links.placeholder")} onChange={(e) => setDraft(e.target.value)} spellCheck={false} autoCapitalize="off" />
        <button className="button primary" type="submit" disabled={!draft.trim()}>
          {t("links.add")}
        </button>
      </form>

      <section className="home-section">
        <div className="home-head">
          <h2>{t("home.toRead")}</h2>
          {toReadCount > 0 && (
            <button className="home-more" onClick={onInbox}>
              {t("home.seeAll", { count: toReadCount })}
            </button>
          )}
        </div>
        {toReadCount === 0 ? <p className="home-empty">{t("home.allRead")}</p> : <ul className="home-grid">{toRead.slice(0, shown).map(card)}</ul>}
      </section>

      <section className="home-section">
        <div className="home-head">
          <h2>{t("home.recent")}</h2>
          {links.length > shown && (
            <button className="home-more" onClick={onLibrary}>
              {t("home.allLinks", { count: links.length })}
            </button>
          )}
        </div>
        {recent.length === 0 ? <p className="home-empty">{t("home.noLinks")}</p> : <ul className="home-grid">{recent.map(card)}</ul>}
      </section>

      <section className="home-section">
        <div className="home-head">
          <h2>{t("home.stats")}</h2>
        </div>
        <div className="stat-grid">
          {tiles.map((x) => (
            <div key={x.label} className="stat">
              <strong>{x.value}</strong>
              <span>{x.label}</span>
            </div>
          ))}
        </div>
        <div className="stat-panels">
          {storage && (
            <div className="stat-panel">
              <h3>{t("home.storage")}</h3>
              <dl>
                <dt>{t("home.database")}</dt>
                <dd>{size(storage.dbBytes)}</dd>
                <dt>{t("home.archivedText")}</dt>
                <dd>{size(storage.textBytes)}</dd>
                <dt>{t("home.files", { count: storage.filesCount })}</dt>
                <dd>{size(storage.filesBytes)}</dd>
                <dt className="total">{t("home.total")}</dt>
                <dd className="total">{size(storage.dbBytes + storage.filesBytes)}</dd>
              </dl>
            </div>
          )}
          {stats.top.length > 0 && (
            <div className="stat-panel">
              <h3>{t("home.topSites")}</h3>
              <ul className="top-sites">
                {stats.top.map(([domain, n]) => (
                  <li key={domain}>
                    <span className="top-name">{domain}</span>
                    <span className="top-bar">
                      <span style={{ width: `${Math.max(6, (n / topMax) * 100)}%` }} />
                    </span>
                    <span className="top-count">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
