// Handles: opening forest tab, relaying messages from content script to forest tab

const FOREST_URL = chrome.runtime.getURL('dist/forest.html');

// Open or focus the forest tab
async function openForest() {
  const tabs = await chrome.tabs.query({ url: FOREST_URL });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: FOREST_URL });
  }
}

// Broadcast a message to any open forest tab(s)
async function broadcastToForest(message) {
  const tabs = await chrome.tabs.query({ url: FOREST_URL });
  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, message);
    } catch (e) {
      // tab may not have listener yet
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'OPEN_FOREST') {
    openForest();
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === 'CHATS_UPDATED' || msg.type === 'CHAT_GREW') {
    broadcastToForest(msg);
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === 'OPEN_CHAT') {
    chrome.tabs.create({ url: msg.url });
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  console.log('[ClaudeForest] Installed v1.0.0');
});
