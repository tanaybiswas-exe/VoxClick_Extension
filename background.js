// VoxClick AI - Universal Cross-Tab & Programmatic Injection Orchestrator
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ voxEnabled: false });
});

function activateTab(tabId, url) {
  if (!tabId || !url || url.startsWith("chrome://") || url.startsWith("edge://") || url.startsWith("about:")) {
    return;
  }
  chrome.tabs.sendMessage(tabId, { type: "SYNC_STATE", enabled: true }).catch(() => {
    // If tab was already open before extension reload, inject CSS & JS dynamically
    chrome.scripting.insertCSS({ target: { tabId }, files: ["styles.css"] }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).catch(() => {});
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SET_GLOBAL_STATE") {
    chrome.storage.local.set({ voxEnabled: msg.enabled }, () => {
      chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
          if (msg.enabled) {
            activateTab(tab.id, tab.url);
          } else if (tab.id) {
            chrome.tabs.sendMessage(tab.id, { type: "SYNC_STATE", enabled: false }).catch(() => {});
          }
        }
      });
      sendResponse({ success: true });
    });
    return true;
  }

  if (msg.type === "OPEN_NEW_TAB") {
    chrome.tabs.create({ url: msg.url || "https://www.google.com", active: true });
  }

  if (msg.type === "CLOSE_CURRENT_TAB" && sender.tab?.id) {
    chrome.tabs.remove(sender.tab.id);
  }

  if (msg.type === "SWITCH_TAB") {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const activeIdx = tabs.findIndex((t) => t.active);
      if (activeIdx === -1 || tabs.length < 2) return;
      const nextIdx = msg.direction === "next"
        ? (activeIdx + 1) % tabs.length
        : (activeIdx - 1 + tabs.length) % tabs.length;
      chrome.tabs.update(tabs[nextIdx].id, { active: true });
    });
  }

  if (msg.type === "SET_ZOOM" && sender.tab?.id) {
    chrome.tabs.getZoom(sender.tab.id, (currentZoom) => {
      let newZoom = currentZoom;
      if (msg.action === "in") newZoom = Math.min(2.5, currentZoom + 0.15);
      if (msg.action === "out") newZoom = Math.max(0.5, currentZoom - 0.15);
      if (msg.action === "reset") newZoom = 1.0;
      chrome.tabs.setZoom(sender.tab.id, newZoom);
    });
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.storage.local.get(["voxEnabled"], (res) => {
    if (res.voxEnabled) {
      chrome.tabs.get(tabId, (tab) => {
        if (tab) activateTab(tabId, tab.url);
      });
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    chrome.storage.local.get(["voxEnabled"], (res) => {
      if (res.voxEnabled) activateTab(tabId, tab.url);
    });
  }
});
