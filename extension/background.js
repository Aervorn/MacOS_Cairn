// Cairn : enregistre la page affichée (bouton, raccourci) ou un lien (clic droit) dans la boîte de réception.
// Cairn ouvert : envoi direct par le serveur local, avec confirmation sur l'icône.
// Cairn fermé : passage par l'adresse cairn://, qui l'ouvre.

const ENDPOINT = "http://127.0.0.1:47821/add";
const msg = (key) => chrome.i18n.getMessage(key);

const BADGES = {
  added: { text: "✓", color: "#30a46c" },
  restored: { text: "✓", color: "#30a46c" },
  duplicate: { text: "=", color: "#3e63dd" },
  opening: { text: "…", color: "#8b8d98" },
  error: { text: "!", color: "#e5484d" },
};

function badge(tabId, kind, title) {
  const b = BADGES[kind];
  chrome.action.setBadgeBackgroundColor({ tabId, color: b.color });
  chrome.action.setBadgeText({ tabId, text: b.text });
  chrome.action.setTitle({ tabId, title });
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: "" });
    chrome.action.setTitle({ tabId, title: msg("savePage") });
  }, 2500);
}

async function save(url, tab) {
  const tabId = tab?.id;
  if (!/^https?:\/\//i.test(url ?? "")) {
    badge(tabId, "error", msg("notWeb"));
    return;
  }
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Cairn": "1" },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(4000),
    });
    const { status } = await response.json();
    if (status === "added") badge(tabId, "added", msg("added"));
    else if (status === "restored") badge(tabId, "restored", msg("restored"));
    else if (status === "duplicate") badge(tabId, "duplicate", msg("duplicate"));
    else badge(tabId, "error", msg("invalid"));
  } catch {
    // Cairn ne répond pas : l'adresse cairn:// le lance et lui transmet le lien
    if (tabId !== undefined) {
      badge(tabId, "opening", msg("opening"));
      chrome.tabs.update(tabId, { url: `cairn://add?url=${encodeURIComponent(url)}` });
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "cairn-link", title: msg("saveLink"), contexts: ["link"] });
  chrome.contextMenus.create({ id: "cairn-page", title: msg("savePage"), contexts: ["page"] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "cairn-link") void save(info.linkUrl, tab);
  if (info.menuItemId === "cairn-page") void save(info.pageUrl ?? tab?.url, tab);
});

chrome.action.onClicked.addListener((tab) => void save(tab.url, tab));
