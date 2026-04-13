const STORAGE_KEY = "github-star-notes";
const TOOLTIP_ID = "star-note-tooltip";
const DIALOG_ID = "star-note-dialog-overlay";
const REPO_LINK_SELECTOR = 'a[href^="/"][href*="/"]';
const DEBUG_PREFIX = "[GitHub Star Notes][content]";

let tooltip = null;
let notesCache = {};
let observer = null;
let lastPageUrl = "";
let locationCheckTimer = null;
let locationWatcherBound = false;

function debugLog(message, details) {
  if (details === undefined) {
    console.log(`${DEBUG_PREFIX} ${message}`);
    return;
  }

  console.log(`${DEBUG_PREFIX} ${message}`, details);
}

function isStarPage(url = window.location.href) {
  try {
    const parsedUrl = new URL(url);
    const pathParts = parsedUrl.pathname.split("/").filter(Boolean);

    if (
      parsedUrl.origin === "https://github.com" &&
      pathParts.length === 1 &&
      parsedUrl.searchParams.get("tab") === "stars"
    ) {
      return true;
    }

    return (
      parsedUrl.origin === "https://github.com" &&
      pathParts[0] === "stars" &&
      Boolean(pathParts[1]) &&
      pathParts[2] === "lists" &&
      Boolean(pathParts[3])
    );
  } catch {
    return false;
  }
}

function getPageUsername(url = window.location.href) {
  const parsedUrl = new URL(url);
  const pathParts = parsedUrl.pathname.split("/").filter(Boolean);

  if (pathParts[0] === "stars" && pathParts[1] && pathParts[2] === "lists") {
    return pathParts[1];
  }

  return pathParts[0] || "";
}

function getRepoProjectName(linkUrl) {
  const parsedUrl = new URL(linkUrl, window.location.origin);
  const pathParts = parsedUrl.pathname.split("/").filter(Boolean);

  if (pathParts.length < 2) {
    return "";
  }

  return pathParts[1];
}

function buildNoteKey(pageUsername, projectName) {
  return `${pageUsername}+${projectName}`;
}

function isRepoHomeUrl(linkUrl) {
  try {
    const parsedUrl = new URL(linkUrl, window.location.origin);
    const pathParts = parsedUrl.pathname.split("/").filter(Boolean);

    return (
      parsedUrl.origin === "https://github.com" &&
      pathParts.length === 2 &&
      !parsedUrl.search &&
      !parsedUrl.hash
    );
  } catch {
    return false;
  }
}

function loadNotes() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      resolve(result[STORAGE_KEY] || {});
    });
  });
}

function saveNotes(notes) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: notes }, resolve);
  });
}

async function refreshNotesCache() {
  notesCache = await loadNotes();
  debugLog("refreshNotesCache", {
    noteKeys: Object.keys(notesCache),
    count: Object.keys(notesCache).length,
  });
}

async function saveNote(noteKey, note) {
  const nextNotes = { ...notesCache };

  if (note) {
    nextNotes[noteKey] = note;
  } else {
    delete nextNotes[noteKey];
  }

  notesCache = nextNotes;
  await saveNotes(nextNotes);
  debugLog("saveNote", {
    noteKey,
    hasNote: Boolean(note),
    noteLength: note.length,
  });
}

function ensureTooltip() {
  if (tooltip?.isConnected) {
    debugLog("ensureTooltip reuse existing tooltip");
    return tooltip;
  }

  tooltip = document.createElement("div");
  tooltip.id = TOOLTIP_ID;
  tooltip.style.cssText = `
    position: fixed;
    z-index: 2147483647;
    max-width: 360px;
    padding: 8px 12px;
    border-radius: 8px;
    background: rgba(33, 38, 45, 0.96);
    color: #f0f6fc;
    font-size: 12px;
    line-height: 1.5;
    box-shadow: 0 10px 30px rgba(1, 4, 9, 0.35);
    pointer-events: none;
    white-space: pre-wrap;
    display: none;
  `;
  document.documentElement.appendChild(tooltip);
  debugLog("ensureTooltip create tooltip");
  return tooltip;
}

function hideTooltip() {
  if (tooltip) {
    tooltip.style.display = "none";
    debugLog("hideTooltip");
  }
}

function positionTooltip(event) {
  if (!tooltip || tooltip.style.display === "none") {
    return;
  }

  const margin = 12;
  const tooltipRect = tooltip.getBoundingClientRect();
  const maxLeft = window.innerWidth - tooltipRect.width - margin;
  const maxTop = window.innerHeight - tooltipRect.height - margin;
  const left = Math.min(event.clientX + margin, Math.max(margin, maxLeft));
  const top = Math.min(event.clientY + margin, Math.max(margin, maxTop));

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function showTooltip(note, event) {
  const currentTooltip = ensureTooltip();
  currentTooltip.textContent = note;
  currentTooltip.style.display = "block";
  debugLog("showTooltip", {
    noteLength: note.length,
    mouseX: event.clientX,
    mouseY: event.clientY,
  });
  positionTooltip(event);
}

function isRepoLink(link) {
  if (!(link instanceof HTMLAnchorElement)) {
    return false;
  }

  if (!isRepoHomeUrl(link.href)) {
    return false;
  }

  return true;
}

function decorateRepoLink(link) {
  if (!isRepoLink(link) || link.dataset.starNoteBound === "true") {
    if (link.dataset.starNoteBound === "true") {
      debugLog("decorateRepoLink skip already bound", { href: link.href });
    }
    return;
  }

  link.dataset.starNoteBound = "true";

  link.addEventListener("mouseenter", (event) => {
    const noteKey = link.dataset.starNoteKey;
    const note = noteKey ? notesCache[noteKey] : "";
    debugLog("link mouseenter", {
      href: link.href,
      noteKey,
      hasNote: Boolean(note),
    });
    if (!note) {
      hideTooltip();
      return;
    }

    showTooltip(note, event);
  });

  link.addEventListener("mousemove", (event) => {
    positionTooltip(event);
  });

  link.addEventListener("mouseleave", () => {
    debugLog("link mouseleave", { href: link.href });
    hideTooltip();
  });
  link.addEventListener("blur", () => {
    debugLog("link blur", { href: link.href });
    hideTooltip();
  });
}

function bindPageLinks() {
  if (!isStarPage()) {
    debugLog("bindPageLinks skip because current page is not star page", {
      url: window.location.href,
    });
    return;
  }

  const pageUsername = getPageUsername();
  let scanned = 0;
  let matched = 0;
  let bound = 0;

  document.querySelectorAll(REPO_LINK_SELECTOR).forEach((link) => {
    scanned += 1;
    if (!isRepoLink(link)) {
      return;
    }

    matched += 1;
    const projectName = getRepoProjectName(link.href);
    if (!projectName) {
      return;
    }

    link.dataset.starNoteKey = buildNoteKey(pageUsername, projectName);
    if (link.dataset.starNoteBound !== "true") {
      bound += 1;
    }
    decorateRepoLink(link);
  });

  debugLog("bindPageLinks completed", {
    url: window.location.href,
    pageUsername,
    scanned,
    matched,
    newlyBound: bound,
  });
}

function closeDialog() {
  const dialog = document.getElementById(DIALOG_ID);
  if (dialog) {
    dialog.remove();
    debugLog("closeDialog remove existing dialog");
  }
}

function createInputDialog({ noteKey, repoLabel, currentNote }) {
  closeDialog();
  debugLog("createInputDialog", {
    noteKey,
    repoLabel,
    hasExistingNote: Boolean(currentNote),
  });

  const overlay = document.createElement("div");
  overlay.id = DIALOG_ID;
  overlay.style.cssText = `
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: rgba(1, 4, 9, 0.55);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  `;

  const dialog = document.createElement("div");
  dialog.style.cssText = `
    width: min(460px, 100%);
    background: #ffffff;
    color: #24292f;
    border-radius: 12px;
    padding: 20px;
    box-shadow: 0 24px 60px rgba(1, 4, 9, 0.25);
  `;

  const title = document.createElement("div");
  title.textContent = `为 ${repoLabel} 添加说明`;
  title.style.cssText = "font-size: 16px; font-weight: 600; margin-bottom: 8px;";

  const desc = document.createElement("div");
  desc.textContent = `存储键：${noteKey}`;
  desc.style.cssText = "font-size: 12px; color: #57606a; margin-bottom: 12px;";

  const textarea = document.createElement("textarea");
  textarea.value = currentNote || "";
  textarea.placeholder = "输入自定义说明，留空并保存可删除说明";
  textarea.style.cssText = `
    width: 100%;
    min-height: 120px;
    resize: vertical;
    box-sizing: border-box;
    padding: 10px 12px;
    font-size: 14px;
    line-height: 1.5;
    border: 1px solid #d0d7de;
    border-radius: 8px;
    outline: none;
  `;

  const actions = document.createElement("div");
  actions.style.cssText = "display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px;";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = "取消";
  cancelBtn.style.cssText = `
    border: 1px solid #d0d7de;
    background: #f6f8fa;
    color: #24292f;
    border-radius: 6px;
    padding: 6px 14px;
    cursor: pointer;
  `;

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.textContent = "保存";
  saveBtn.style.cssText = `
    border: none;
    background: #2da44e;
    color: #ffffff;
    border-radius: 6px;
    padding: 6px 14px;
    cursor: pointer;
  `;

  cancelBtn.addEventListener("click", closeDialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      debugLog("dialog overlay click close");
      closeDialog();
    }
  });

  textarea.addEventListener("keydown", async (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      await handleSave();
    }
  });

  async function handleSave() {
    const nextNote = textarea.value.trim();
    debugLog("dialog save", {
      noteKey,
      repoLabel,
      noteLength: nextNote.length,
    });
    await saveNote(noteKey, nextNote);
    bindPageLinks();
    closeDialog();
  }

  saveBtn.addEventListener("click", handleSave);

  actions.append(cancelBtn, saveBtn);
  dialog.append(title, desc, textarea, actions);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  textarea.focus();
}

function findLinkByUrl(linkUrl) {
  const normalized = new URL(linkUrl, window.location.origin).href;
  const result = Array.from(document.querySelectorAll(REPO_LINK_SELECTOR)).find(
    (link) => link.href === normalized && isRepoLink(link)
  );
  debugLog("findLinkByUrl", {
    linkUrl,
    normalized,
    found: Boolean(result),
  });
  return result;
}

function openNoteDialogFromLink(linkUrl) {
  debugLog("openNoteDialogFromLink", {
    pageUrl: window.location.href,
    linkUrl,
  });
  if (!isStarPage()) {
    debugLog("openNoteDialogFromLink skip because current page is not star page", {
      pageUrl: window.location.href,
    });
    return;
  }

  const targetLink = findLinkByUrl(linkUrl);
  if (!targetLink) {
    debugLog("openNoteDialogFromLink skip because target link was not found", {
      linkUrl,
    });
    return;
  }

  const pageUsername = getPageUsername();
  const projectName = getRepoProjectName(targetLink.href);
  if (!pageUsername || !projectName) {
    return;
  }

  const noteKey = buildNoteKey(pageUsername, projectName);
  const repoLabel = `${pageUsername}/${projectName}`;
  debugLog("openNoteDialogFromLink resolved target", {
    pageUsername,
    projectName,
    noteKey,
    repoLabel,
  });
  createInputDialog({
    noteKey,
    repoLabel,
    currentNote: notesCache[noteKey] || "",
  });
}

function notifyBackgroundPageState() {
  debugLog("notifyBackgroundPageState", {
    url: window.location.href,
    isStarPage: isStarPage(),
  });
  chrome.runtime.sendMessage({
    action: "star-page-state",
    url: window.location.href,
  });
}

async function activateForCurrentPage() {
  debugLog("activateForCurrentPage start", {
    url: window.location.href,
    isStarPage: isStarPage(),
  });
  hideTooltip();
  closeDialog();

  if (!isStarPage()) {
    debugLog("activateForCurrentPage stop because page is not supported", {
      url: window.location.href,
    });
    return;
  }

  await refreshNotesCache();
  ensureTooltip();
  bindPageLinks();
  debugLog("activateForCurrentPage done", {
    url: window.location.href,
  });
}

function handleUrlChange() {
  const currentUrl = window.location.href;
  if (currentUrl === lastPageUrl) {
    return;
  }

  debugLog("handleUrlChange", {
    previousUrl: lastPageUrl,
    currentUrl,
  });
  lastPageUrl = currentUrl;
  activateForCurrentPage();
  notifyBackgroundPageState();
}

function startLocationWatcher() {
  if (locationCheckTimer) {
    debugLog("startLocationWatcher skip because watcher already exists");
    return;
  }

  const wrappedHandler = () => window.setTimeout(handleUrlChange, 0);
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  history.pushState = function pushState(...args) {
    const result = originalPushState.apply(this, args);
    debugLog("history.pushState", { args });
    wrappedHandler();
    return result;
  };

  history.replaceState = function replaceState(...args) {
    const result = originalReplaceState.apply(this, args);
    debugLog("history.replaceState", { args });
    wrappedHandler();
    return result;
  };

  if (!locationWatcherBound) {
    window.addEventListener("popstate", wrappedHandler);
    debugLog("addEventListener popstate");
    window.addEventListener("hashchange", wrappedHandler);
    debugLog("addEventListener hashchange");
    locationWatcherBound = true;
  }

  locationCheckTimer = window.setInterval(handleUrlChange, 800);
  debugLog("startLocationWatcher interval created", { intervalMs: 800 });
}

function startDomObserver() {
  if (observer) {
    debugLog("startDomObserver skip because observer already exists");
    return;
  }

  observer = new MutationObserver(() => {
    if (isStarPage()) {
      debugLog("MutationObserver callback on supported page", {
        url: window.location.href,
      });
      bindPageLinks();
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  debugLog("startDomObserver observe documentElement");
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes[STORAGE_KEY]) {
    return;
  }

  notesCache = changes[STORAGE_KEY].newValue || {};
  debugLog("storage.onChanged", {
    noteKeys: Object.keys(notesCache),
    count: Object.keys(notesCache).length,
  });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.action !== "open-note-dialog") {
    return;
  }

  debugLog("runtime.onMessage open-note-dialog", message);
  openNoteDialogFromLink(message.linkUrl);
});

function boot() {
  debugLog("boot", {
    readyState: document.readyState,
    url: window.location.href,
  });
  startLocationWatcher();
  startDomObserver();
  handleUrlChange();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
