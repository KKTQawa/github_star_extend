const MENU_ID = "add-note";
const MENU_TITLE = "添加说明";
const GITHUB_URL_PATTERNS = ["https://github.com/*"];
const DEBUG_PREFIX = "[GitHub Star Notes][background]";

function debugLog(message, details) {
  if (details === undefined) {
    console.log(`${DEBUG_PREFIX} ${message}`);
    return;
  }

  console.log(`${DEBUG_PREFIX} ${message}`, details);
}

function createMenu() {
  debugLog("createMenu", {
    targetUrlPatterns: GITHUB_URL_PATTERNS,
    documentUrlPatterns: GITHUB_URL_PATTERNS,
  });

  chrome.contextMenus.create(
    {
      id: MENU_ID,
      title: MENU_TITLE,
      contexts: ["link"],
      targetUrlPatterns: GITHUB_URL_PATTERNS,
      documentUrlPatterns: GITHUB_URL_PATTERNS,
      visible: false,
    },
    () => {
      if (chrome.runtime.lastError) {
        debugLog("createMenu result", {
          error: chrome.runtime.lastError.message,
        });
        return;
      }

      debugLog("createMenu result", { created: true });
    }
  );
}

function ensureMenu() {
  debugLog("ensureMenu start");
  chrome.contextMenus.remove(MENU_ID, () => {
    if (chrome.runtime.lastError) {
      debugLog("ensureMenu remove existing menu", {
        error: chrome.runtime.lastError.message,
      });
    } else {
      debugLog("ensureMenu remove existing menu", { removed: true });
    }

    createMenu();
  });
}

function isStarPage(url = "") {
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

function isRepoHomeLink(url = "") {
  try {
    const parsedUrl = new URL(url);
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

async function setMenuVisibility(tabId, url) {
  if (typeof tabId !== "number") {
    debugLog("skip setMenuVisibility because tabId is invalid", { tabId, url });
    return;
  }

  try {
    const visible = isStarPage(url);
    debugLog("setMenuVisibility", { tabId, url, visible });
    await chrome.contextMenus.update(MENU_ID, {
      visible,
    });
  } catch (error) {
    console.warn("Failed to update context menu visibility:", error);
  }
}

debugLog("service worker loaded");
ensureMenu();

chrome.runtime.onInstalled.addListener((details) => {
  debugLog("runtime.onInstalled", details);
  ensureMenu();
});

chrome.runtime.onStartup.addListener(() => {
  debugLog("runtime.onStartup");
  ensureMenu();
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    debugLog("tabs.onActivated", { tabId, url: tab.url });
    await setMenuVisibility(tabId, tab.url);
  } catch (error) {
    console.warn("Failed to refresh menu on tab activation:", error);
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  debugLog("tabs.onUpdated", {
    tabId,
    changeInfo,
    tabUrl: tab?.url,
  });

  if (typeof changeInfo.url === "string") {
    setMenuVisibility(tabId, changeInfo.url);
    return;
  }

  if (changeInfo.status === "complete") {
    setMenuVisibility(tabId, tab.url);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.action !== "star-page-state") {
    return false;
  }

  debugLog("runtime message star-page-state", {
    message,
    senderTabId: sender.tab?.id,
    senderUrl: sender.tab?.url,
  });
  setMenuVisibility(sender.tab?.id, message.url)
    .then(() => sendResponse({ ok: true }))
    .catch((error) => {
      console.warn("Failed to sync menu from content script:", error);
      sendResponse({ ok: false });
    });

  return true;
});

chrome.contextMenus.onShown.addListener((info, tab) => {
  const pageUrl = info.pageUrl || tab?.url || "";
  const linkUrl = info.linkUrl || "";
  const pageMatched = isStarPage(pageUrl);
  const linkMatched = isRepoHomeLink(linkUrl);
  const shouldShow = pageMatched && linkMatched;

  debugLog("contextMenus.onShown", {
    pageUrl,
    linkUrl,
    pageMatched,
    linkMatched,
    shouldShow,
    contexts: info.contexts,
    selectionText: info.selectionText,
    menuIds: info.menuIds,
  });

  chrome.contextMenus.update(
    MENU_ID,
    {
      title: MENU_TITLE,
      visible: shouldShow,
      enabled: shouldShow,
    },
    () => {
      if (chrome.runtime.lastError) {
        console.warn("Failed to refresh context menu:", chrome.runtime.lastError.message);
        return;
      }

      debugLog("contextMenus.refresh", { shouldShow, pageUrl, linkUrl });
      chrome.contextMenus.refresh();
    }
  );
});

chrome.contextMenus.onHidden.addListener(() => {
  debugLog("contextMenus.onHidden");
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  debugLog("contextMenus.onClicked", {
    menuItemId: info.menuItemId,
    pageUrl: tab?.url,
    linkUrl: info.linkUrl,
  });

  if (info.menuItemId !== MENU_ID || !tab?.id || !tab.url || !info.linkUrl) {
    debugLog("ignore onClicked because payload is incomplete", {
      menuItemId: info.menuItemId,
      tabId: tab?.id,
      tabUrl: tab?.url,
      linkUrl: info.linkUrl,
    });
    return;
  }

  if (!isStarPage(tab.url) || !isRepoHomeLink(info.linkUrl)) {
    debugLog("ignore onClicked because page or link is invalid", {
      pageUrl: tab.url,
      linkUrl: info.linkUrl,
      pageMatched: isStarPage(tab.url),
      linkMatched: isRepoHomeLink(info.linkUrl),
    });
    return;
  }

  debugLog("send open-note-dialog message", {
    tabId: tab.id,
    pageUrl: tab.url,
    linkUrl: info.linkUrl,
  });
  chrome.tabs.sendMessage(tab.id, {
    action: "open-note-dialog",
    linkUrl: info.linkUrl,
    pageUrl: tab.url,
  });
});
