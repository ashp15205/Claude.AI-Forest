// Scrapes Claude.ai sidebar chat list and current conversation message count.
// Persists to chrome.storage.local under key 'forest_chats'.

(() => {
  if (window.__claudeForestInjected) return;
  window.__claudeForestInjected = true;

  const STORAGE_KEY = 'forest_chats';
  const DELETED_KEY = 'forest_deleted_chats';
  const SETTINGS_KEY = 'forest_settings';
  let extensionContextValid = true;
  let sidebarObserver = null;
  const activeTimers = new Set();

  function isExtensionContextError(error) {
    return /Extension context invalidated|context invalidated/i.test(String(error && (error.message || error)));
  }

  function shutdownStaleContentScript(error) {
    if (!isExtensionContextError(error)) return false;
    extensionContextValid = false;
    for (const timer of activeTimers) clearInterval(timer);
    activeTimers.clear();
    clearTimeout(window.__cfSyncTimer);
    if (sidebarObserver) {
      sidebarObserver.disconnect();
      sidebarObserver = null;
    }
    document.getElementById('claude-forest-toggle')?.remove();
    return true;
  }

  function hasExtensionContext() {
    try {
      return extensionContextValid && typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id) && Boolean(chrome.storage?.local);
    } catch (error) {
      shutdownStaleContentScript(error);
      return false;
    }
  }

  async function safeStorageGet(keys) {
    if (!hasExtensionContext()) return null;
    try {
      return await chrome.storage.local.get(keys);
    } catch (error) {
      if (!shutdownStaleContentScript(error)) console.warn('[ClaudeForest] storage get failed', error);
      return null;
    }
  }

  async function safeStorageSet(value) {
    if (!hasExtensionContext()) return false;
    try {
      await chrome.storage.local.set(value);
      return true;
    } catch (error) {
      if (!shutdownStaleContentScript(error)) console.warn('[ClaudeForest] storage set failed', error);
      return false;
    }
  }

  async function safeSendMessage(message) {
    if (!hasExtensionContext()) return false;
    try {
      await chrome.runtime.sendMessage(message);
      return true;
    } catch (error) {
      if (!shutdownStaleContentScript(error)) {
        // Forest/background may simply not be listening yet. That is harmless.
      }
      return false;
    }
  }

  // ----- Topic detection (keyword → species) -----
  const SPECIES_KEYWORDS = {
    pine:    ['code','bug','function','api','python','javascript','js','ts','react','node','sql','docker','git','algorithm','debug','error','syntax','compile','script','programming','dev','backend','frontend','database','typescript','rust','golang','java','c++','build','deploy'],
    willow:  ['story','poem','poetry','novel','lyric','song','write','writing','character','creative','fiction','chapter','verse','rhyme','tale','narrative','dialogue','screenplay','idea','brainstorm','design','art','draw','paint','sketch','imagine','concept art','aesthetic','mood','vibe','inspiration','color','palette'],
    oak:     ['learn','explain','teach','what is','how does','why','history','meaning','definition','understand','concept','theory','study','lesson','tutorial','introduction','overview'],
    cherry:  ['help','advice','feel','think','life','career','relationship','decision','should','anxiety','goal','personal','habit','plan','motivation','stress'],
    crystal: ['math','equation','calculate','solve','formula','physics','geometry','algebra','calculus','statistics','probability','derivative','integral','matrix','vector','number','proof','theorem'],
  };

  function detectSpecies(title) {
    const t = (title || '').toLowerCase();
    if (!t) return 'birch';
    let best = 'birch';
    let bestScore = 0;
    for (const [sp, words] of Object.entries(SPECIES_KEYWORDS)) {
      let score = 0;
      for (const w of words) {
        if (t.includes(w)) score += w.length > 4 ? 2 : 1;
      }
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    return best;
  }

  // ----- Stable deterministic seed from chat id (for tree position/variation) -----
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
  }

  function estimateMessages(chat, index, total) {
    const title = (chat.title || '').toLowerCase();
    const species = detectSpecies(title);
    const depthBySpecies = {
      pine: 24,
      willow: 18,
      oak: 28,
      cherry: 16,
      crystal: 22,
      birch: 8,
    };
    const olderBias = total <= 1 ? 0 : index / Math.max(1, total - 1);
    const titleDepth = Math.min(16, Math.floor(title.length / 7));
    const seededNoise = hashSeed(chat.id) % 11;
    return Math.max(6, Math.round(8 + depthBySpecies[species] * olderBias + titleDepth + seededNoise));
  }

  // ----- Storage helpers -----
  async function saveForestData(chats, deletedChats) {
    return safeStorageSet({
      [STORAGE_KEY]: chats,
      [DELETED_KEY]: deletedChats,
    });
  }

  // ----- Scrape sidebar chats -----
  // Claude.ai sidebar links look like /chat/<uuid>
  // ----- Fetch all history quietly via API -----
  async function fetchHistoryQuietly() {
    if (!hasExtensionContext()) return;
    try {
      const orgsRes = await fetch('/api/organizations');
      if (!orgsRes.ok) return;
      const orgs = await orgsRes.json();
      if (!orgs || !orgs.length) return;
      
      const orgId = orgs[0].uuid;
      const chatsRes = await fetch(`/api/organizations/${orgId}/chat_conversations`);
      if (!chatsRes.ok) return;
      
      const chatsData = await chatsRes.json();
      if (!chatsData || !chatsData.length) return;

      const data = await safeStorageGet([STORAGE_KEY]);
      const chats = (data && data[STORAGE_KEY]) ? data[STORAGE_KEY] : {};
      let changed = false;
      const now = Date.now();
      const total = chatsData.length;

      chatsData.forEach((c, index) => {
        const id = c.uuid;
        const title = c.name || 'Untitled chat';
        const url = `https://claude.ai/chat/${id}`;
        
        if (!chats[id]) {
          chats[id] = {
            id,
            title,
            url,
            species: detectSpecies(title),
            messages: estimateMessages({ id, title }, index, total),
            messageCountSource: 'estimated',
            seed: hashSeed(id),
            firstSeen: now,
            lastSeen: now,
          };
          changed = true;
        }
      });

      if (changed) {
        await saveForestData(chats, await safeStorageGet([DELETED_KEY]).then(d => d ? d[DELETED_KEY] : {}));
        safeSendMessage({ type: 'CHATS_UPDATED' });
      }
    } catch (e) {
      console.warn('[ClaudeForest] Quiet history fetch failed:', e);
    }
  }

  // ----- Count messages in currently open chat -----
  function countCurrentChatMessages() {
    // Claude uses various selectors over time; try several.
    const userMessages = document.querySelectorAll('[data-testid="user-message"], [data-testid*="user-message"]').length;
    const assistantMessages = document.querySelectorAll('[data-testid="assistant-message"], [data-testid*="assistant-message"]').length;
    if (userMessages || assistantMessages) return userMessages + assistantMessages;

    const allMessages = document.querySelectorAll('[data-testid="message"], [data-testid*="conversation-turn"]').length;
    if (allMessages) return allMessages;

    const turns = document.querySelectorAll('[class*="ConversationTurn"], [class*="conversation-turn"], main article').length;
    if (turns) return turns;

    const visibleUserBubbles = document.querySelectorAll('div[class*="message"][class*="user"], div[class*="font-user-message"]').length;
    return visibleUserBubbles ? visibleUserBubbles * 2 : 0;
  }

  function getCurrentChatId() {
    const m = location.pathname.match(/\/chat\/([a-f0-9-]{8,})/i);
    return m ? m[1] : null;
  }

  function scrapeSidebar() {
    const results = [];
    const anchors = document.querySelectorAll('a[href*="/chat/"], a[href^="/chat/"]');
    const seen = new Set();
    anchors.forEach(a => {
      const rawHref = a.getAttribute('href') || '';
      const m = rawHref.match(/\/chat\/([a-f0-9-]{8,})/i);
      if (!m) return;
      const id = m[1];
      if (seen.has(id)) return;
      seen.add(id);
      const textCandidates = [
        a.getAttribute('aria-label'),
        a.getAttribute('title'),
        a.querySelector('[title]')?.getAttribute('title'),
        a.querySelector('[aria-label]')?.getAttribute('aria-label'),
        a.innerText,
        a.textContent,
      ];
      const title = (textCandidates.find(Boolean) || 'Untitled chat')
        .replace(/\s+/g, ' ')
        .trim()
        .split('\n')[0]
        .slice(0, 200) || 'Untitled chat';
      const url = rawHref.startsWith('http')
        ? rawHref.split('?')[0]
        : `https://claude.ai${rawHref.split('?')[0]}`;
      results.push({ id, title, url });
    });
    return results;
  }

  function scrapeUsername() {
    try {
      const sidebar = document.querySelector('nav') || document.querySelector('.flex-col.overflow-hidden') || document.body;
      
      // Get all visible text nodes in order
      const walker = document.createTreeWalker(sidebar, NodeFilter.SHOW_TEXT, null, false);
      let node;
      const textNodes = [];
      while (node = walker.nextNode()) {
        const text = node.nodeValue.trim();
        if (text) textNodes.push(text);
      }
      
      // Search backwards for the plan indicator (e.g. "Free plan", "Pro plan")
      for (let i = textNodes.length - 1; i >= 0; i--) {
        const lower = textNodes[i].toLowerCase();
        if (lower.includes('plan') || lower.includes('upgrade') || lower.includes('pro')) {
          // The username is typically the text node immediately preceding the plan
          // (skipping 1-character avatar initials like "A")
          for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
            const candidate = textNodes[j];
            if (candidate.length > 1 && !candidate.toLowerCase().includes('settings') && !candidate.toLowerCase().includes('claude')) {
              return candidate;
            }
          }
        }
      }
      
      // Fallback: just return the second-to-last valid text if no "plan" is found
      if (textNodes.length >= 2) {
        return textNodes[textNodes.length - 2];
      }
    } catch (e) {}
    return "Explorer"; // Fallback
  }

  // ----- Sync logic -----
  let syncPending = false;
  async function syncSidebar() {
    if (syncPending || !hasExtensionContext()) return;
    syncPending = true;
    try {
      const scraped = scrapeSidebar();
      const username = scrapeUsername();
      
      // Save username to settings/storage so the React app can read it
      await safeStorageSet({ forest_username: username });

      if (scraped.length === 0) return;
      const data = await safeStorageGet([STORAGE_KEY, DELETED_KEY]);
      if (!data) return;
      const chats = data[STORAGE_KEY] || {};
      const deletedChats = {};
      const previousDeletedChats = data[DELETED_KEY] || {};
      const now = Date.now();
      for (const [id, chat] of Object.entries(previousDeletedChats)) {
        if (!chats[id]) {
          chats[id] = {
            ...chat,
            deleted: false,
            restoredFromGraveyard: true,
            lastSeen: chat.lastSeen || now,
          };
        }
      }
      let changed = Object.keys(previousDeletedChats).length > 0;
      const total = scraped.length;
      for (const [index, c] of scraped.entries()) {
        const prev = chats[c.id];
        const estimatedMessages = estimateMessages(c, index, total);
        if (!prev) {
          chats[c.id] = {
            id: c.id,
            title: c.title,
            url: c.url,
            species: detectSpecies(c.title),
            messages: estimatedMessages,
            messageCountSource: 'estimated',
            seed: hashSeed(c.id),
            firstSeen: now,
            lastSeen: now,
          };
          changed = true;
        } else {
          if (prev.title !== c.title) {
            prev.title = c.title;
            prev.species = detectSpecies(c.title);
            changed = true;
          }
          if (prev.messageCountSource !== 'exact' && (prev.messages || 0) < estimatedMessages) {
            prev.messages = estimatedMessages;
            prev.messageCountSource = 'estimated';
            changed = true;
          }
          prev.lastSeen = now;
          prev.url = c.url;
          if (prev.deleted) {
            prev.deleted = false;
            changed = true;
          }
        }
      }
      // Update current chat message count
      const curId = getCurrentChatId();
      if (curId && chats[curId]) {
        const msgs = countCurrentChatMessages();
        if (msgs > 0 && msgs > (chats[curId].messages || 0)) {
          const prevMsgs = chats[curId].messages || 0;
          chats[curId].messages = msgs;
          chats[curId].messageCountSource = 'exact';
          chats[curId].lastSeen = now;
          changed = true;
          // Notify forest of growth
          safeSendMessage({
            type: 'CHAT_GREW',
            id: curId,
            messages: msgs,
            delta: msgs - prevMsgs,
          });
        }
      }
      if (changed) {
        await saveForestData(chats, deletedChats);
        safeSendMessage({ type: 'CHATS_UPDATED' });
      }
    } catch (e) {
      if (!shutdownStaleContentScript(e)) console.warn('[ClaudeForest] sync error', e);
    } finally {
      syncPending = false;
    }
  }

  // ----- Sidebar toggle button -----
  let isMapping = false;
  
  async function scrapeAllByScrolling(btn) {
    if (isMapping) return;
    isMapping = true;
    
    // Update UI
    const originalHtml = btn.innerHTML;
    btn.innerHTML = `<span>🌲 Mapping Forest...</span>`;
    btn.style.opacity = '0.8';
    btn.style.cursor = 'wait';
    
    try {
      // Find the scrollable container.
      const chatLinks = Array.from(document.querySelectorAll('a[href^="/chat/"]'));
      let scrollContainer = null;
      if (chatLinks.length > 0) {
        let el = chatLinks[0].parentElement;
        while (el && el !== document.body) {
          const style = window.getComputedStyle(el);
          if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
            scrollContainer = el;
            break;
          }
          el = el.parentElement;
        }
      }
      
      if (scrollContainer) {
        let lastLinkCount = 0;
        let retries = 0;
        const MAX_RETRIES = 5; // How many times to try scrolling without getting new links
        const TIMEOUT_MS = 20000; // Hard timeout of 20 seconds
        const startTime = Date.now();
        
        while (retries < MAX_RETRIES && (Date.now() - startTime < TIMEOUT_MS)) {
          scrollContainer.scrollTop = scrollContainer.scrollHeight;
          
          // Wait for DOM to update and network request to finish
          await new Promise(r => setTimeout(r, 800));
          
          // Count links
          const newCount = document.querySelectorAll('a[href^="/chat/"]').length;
          if (newCount > lastLinkCount) {
            lastLinkCount = newCount;
            retries = 0; // reset retries since we found new chats
            await syncSidebar(); // parse what we found so far
          } else {
            retries++;
          }
        }
      }
    } catch (e) {
      console.warn('[ClaudeForest] Mapping error:', e);
    } finally {
      // Final sync just in case
      await syncSidebar();
      
      // Reset UI and open forest
      btn.innerHTML = originalHtml;
      btn.style.opacity = '1';
      btn.style.cursor = 'pointer';
      isMapping = false;
      safeSendMessage({ type: 'OPEN_FOREST' });
    }
  }

  function injectToggleButton() {
    if (document.getElementById('claude-forest-toggle')) return;
    const btn = document.createElement('button');
    btn.id = 'claude-forest-toggle';
    btn.title = 'Open AI Forest';
    btn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="14" x2="12" y2="22" stroke="#5c4033" stroke-width="4" />
        <line x1="10" y1="22" x2="14" y2="22" stroke="#5c4033" stroke-width="2" />
        <path d="M12 2 L4 14 H20 Z" fill="#6abf4b" stroke="#2f5a25" stroke-width="1"/>
        <line x1="9" y1="9" x2="15" y2="9" stroke="#2f5a25" stroke-width="2" />
      </svg>
      <span>AI Forest</span>
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      scrapeAllByScrolling(btn);
    });
    document.body.appendChild(btn);
  }

  async function loadSettings() {
    const data = await safeStorageGet(SETTINGS_KEY);
    if (!data) return { enabled: false };
    return data[SETTINGS_KEY] || { enabled: true };
  }

  async function init() {
    if (!hasExtensionContext()) return;
    const settings = await loadSettings();
    if (settings.enabled !== false) {
      injectToggleButton();
    }
    syncSidebar();
    setTimeout(fetchHistoryQuietly, 1000); // Fetch all history once in the background
    
    // Observe DOM changes (sidebar updates, message additions)
    sidebarObserver = new MutationObserver(() => {
      if (!hasExtensionContext()) return;
      clearTimeout(window.__cfSyncTimer);
      window.__cfSyncTimer = setTimeout(syncSidebar, 800);
    });
    sidebarObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    
    // Re-sync on URL changes (SPA navigation)
    let lastUrl = location.href;
    const urlTimer = setInterval(() => {
      if (!hasExtensionContext()) return;
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        setTimeout(syncSidebar, 1200);
      }
    }, 1000);
    activeTimers.add(urlTimer);
    
    // Periodic sync
    const syncTimer = setInterval(syncSidebar, 5000);
    activeTimers.add(syncTimer);
  }

  // Listen for settings changes from popup/forest
  if (hasExtensionContext()) {
    try {
      chrome.storage.onChanged.addListener((changes) => {
        if (!hasExtensionContext()) return;
        if (changes[SETTINGS_KEY]) {
          const newVal = changes[SETTINGS_KEY].newValue || {};
          const btn = document.getElementById('claude-forest-toggle');
          if (newVal.enabled === false && btn) btn.remove();
          if (newVal.enabled !== false && !btn) injectToggleButton();
        }
      });
    } catch (error) {
      shutdownStaleContentScript(error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
