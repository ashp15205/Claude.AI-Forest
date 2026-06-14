const STORAGE_KEY = 'forest_chats';
const SETTINGS_KEY = 'forest_settings';

const els = {
  trees: document.getElementById('p-trees'),
  messages: document.getElementById('p-messages'),
  species: document.getElementById('p-species'),
  open: document.getElementById('btn-open'),
  enabled: document.getElementById('enabled-toggle'),
};

async function loadPopup() {
  const data = await chrome.storage.local.get([STORAGE_KEY, SETTINGS_KEY]);
  const chats = Object.values(data[STORAGE_KEY] || {});
  const settings = Object.assign({ enabled: true }, data[SETTINGS_KEY] || {});

  els.trees.textContent = chats.length;
  els.messages.textContent = chats.reduce((sum, chat) => sum + (chat.messages || 0), 0);
  els.species.textContent = new Set(chats.map((chat) => chat.species || 'birch')).size;
  els.enabled.checked = settings.enabled !== false;
}

els.open.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_FOREST' });
  window.close();
});

els.enabled.addEventListener('change', async () => {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  const settings = Object.assign({ enabled: true }, data[SETTINGS_KEY] || {});
  settings.enabled = els.enabled.checked;
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes[STORAGE_KEY] || changes[SETTINGS_KEY]) loadPopup();
});

loadPopup();
