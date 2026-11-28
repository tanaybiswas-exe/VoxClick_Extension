// VoxClick AI - Global State & Cross-Tab Orchestrator
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ voxEnabled: false });
});

// Listen for global toggle from popup or content HUD
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SET_GLOBAL_STATE") {
    chrome.storage.local.set({ voxEnabled: msg.enabled }, () => {
      // Broadcast new state to ALL open tabs immediately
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

  if (msg.type === "OPEN_NEW_TAB") {
    chrome.tabs.create({ url: msg.url, active: true });
  }
});

// Automatically activate VoxClick when switching to another tab or opening a new page
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.storage.local.get(["voxEnabled"], (res) => {
    chrome.tabs.sendMessage(tabId, {
      type: "SYNC_STATE",
      enabled: Boolean(res.voxEnabled)
    }).catch(() => {});
  });
});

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