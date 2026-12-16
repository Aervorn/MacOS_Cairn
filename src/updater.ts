/* Mises à jour : plugin updater de Tauri (latest.json de la dernière release). Désactivées en développement.
   Les notes de version (deux langues) sont dans `notes` : voir aervorn-ui, composant UpdateNotes. */
import { useSyncExternalStore } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { errorText } from "aervorn-ui";

export interface UpdaterState {
  status: "idle" | "checking" | "upToDate" | "available" | "installing" | "error";
  version: string | null;
  notes: string | null;
  error: string | null;
}

export const updatesEnabled = !import.meta.env.DEV;

let state: UpdaterState = { status: "idle", version: null, notes: null, error: null };
const listeners = new Set<() => void>();
const set = (next: Partial<UpdaterState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
let pending: Update | null = null;

export const useUpdater = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

/** `quiet` : recherche automatique, une erreur (hors ligne…) ne s'affiche pas. */
export async function checkForUpdates(quiet = false) {
  if (!updatesEnabled || state.status === "checking" || state.status === "installing") return;
  set({ status: "checking", error: null });
  try {
    pending = await check();
    set({ status: pending ? "available" : "upToDate", version: pending?.version ?? null, notes: pending?.body ?? null });
  } catch (e) {
    set(quiet ? { status: "idle" } : { status: "error", error: errorText(e) });
  }
}

export async function installUpdate() {
  if (!pending) return;
  set({ status: "installing", error: null });
  try {
    await pending.downloadAndInstall();
    await relaunch();
  } catch (e) {
    set({ status: "error", error: errorText(e) });
  }
}
