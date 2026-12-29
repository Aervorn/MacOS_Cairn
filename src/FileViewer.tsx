import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ExternalLink, FolderSearch } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";
import { PdfViewer } from "./PdfViewer";
import { archiveErrorText, openFile, revealFile, type ArchiveStatus, type FileInfo, type Link } from "./links";

const size = (bytes: number) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`);

/** Affiche le fichier enregistré (PDF, image, vidéo, audio) dans la zone de lecture. */
export function FileViewer({ link, file, status }: { link: Link; file: FileInfo; status: ArchiveStatus }) {
  const { t } = useTranslation();
  const src = convertFileSrc(file.path);
  // L'erreur enregistrée peut dater d'un ancien essai : elle ne s'affiche que si l'archivage a été lancé dans cet écran
  const [tried, setTried] = useState(status.archiving);
  useEffect(() => {
    const started = (e: Event) => {
      if ((e as CustomEvent<number>).detail === link.id) setTried(true);
    };
    window.addEventListener("archive-started", started);
    return () => window.removeEventListener("archive-started", started);
  }, [link.id]);
  const act = (job: Promise<void>) => job.catch((e) => showToast(errorText(e)));
  return (
    <div className="file-viewer">
      <div className="file-bar">
        <span className="file-name" title={file.name}>
          {file.name}
        </span>
        <span className="file-size">{size(file.size)}</span>
        <button className="button" onClick={() => void act(revealFile(link.id))}>
          <FolderSearch size={14} strokeWidth={1.75} /> {t("file.reveal")}
        </button>
        <button className="button" onClick={() => void act(openFile(link.id))}>
          <ExternalLink size={14} strokeWidth={1.75} /> {t("file.open")}
        </button>
      </div>
      {status.archiving && (
        <div className="progress" role="progressbar" aria-busy="true" aria-label={t("reader.archiving")}>
          <span />
        </div>
      )}
      {tried && !status.archiving && status.error && (
        <p className="error-text">
          {archiveErrorText(t, status.error)} {t("file.kept")}
        </p>
      )}
      <div className="file-stage">
        {file.kind === "image" && <img className="file-image" src={src} alt={file.name} />}
        {file.kind === "pdf" && <PdfViewer src={src} linkId={link.id} />}
        {file.kind === "video" && <video className="file-media" src={src} controls />}
        {file.kind === "audio" && <audio className="file-audio" src={src} controls />}
      </div>
    </div>
  );
}
