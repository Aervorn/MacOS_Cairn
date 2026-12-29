import { getIdentifier, getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { createUpdater, errorText, pluginBackend } from "aervorn-ui";
import { saveDrafts } from "./drafts";
import i18n from "./i18n";
import { workInProgress } from "./links";

/** Mises à jour : logique, textes et interface d'aervorn-ui, communs à toutes les apps. */
export const updater = createUpdater({
  name: "Cairn",
  // Relance de Cairn plutôt que celle du plugin process, qui rouvre l'app derrière les autres fenêtres
  backend: pluginBackend(check, () => invoke<void>("relaunch")),
  version: getVersion,
  identifier: getIdentifier,
  dev: import.meta.env.DEV,
  language: () => i18n.language,
  // La relance couperait un archivage ou un téléchargement de vidéo, qui ne reprendrait pas : elle est alors annulée
  beforeRelaunch: async () => {
    try {
      await saveDrafts();
    } catch (e) {
      throw new Error(i18n.t("relaunch.unsaved", { detail: errorText(e) }));
    }
    if (await workInProgress()) throw new Error(i18n.t("relaunch.busy"));
  },
});
