// VoxClick AI - Universal Cross-Tab & Browser Orchestrator
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ voxEnabled: false });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SET_GLOBAL_STATE") {
    chrome.storage.local.set({ voxEnabled: msg.enabled }, () => {
      chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
          if (tab.id) {
            chrome.tabs.sendMessage(tab.id, {
              type: "SYNC_STATE",
              enabled: msg.enabled
            }).catch(() => {});
          }
        }
      });
      sendResponse({ success: true });
    });
    return true;
  }

  // Open any website or active web hub (never a dead restricted chrome://newtab)
  if (msg.type === "OPEN_NEW_TAB") {
    chrome.tabs.create({ url: msg.url || "https://www.google.com", active: true });
  }

  // Close current tab hands-free
  if (msg.type === "CLOSE_CURRENT_TAB" && sender.tab?.id) {
    chrome.tabs.remove(sender.tab.id);
  }

  // Switch to Next or Previous Tab hands-free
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

  // Zoom control hands-free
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

// Auto-sync when switching tabs
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.storage.local.get(["voxEnabled"], (res) => {
    chrome.tabs.sendMessage(tabId, {
      type: "SYNC_STATE",
      enabled: Boolean(res.voxEnabled)
    }).catch(() => {});
  });
});

// Auto-activate on every newly loaded webpage
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    chrome.storage.local.get(["voxEnabled"], (res) => {
      if (res.voxEnabled) {
        chrome.tabs.sendMessage(tabId, {
          type: "SYNC_STATE",
          enabled: true
        }).catch(() => {});
      }
    });
  }
});
