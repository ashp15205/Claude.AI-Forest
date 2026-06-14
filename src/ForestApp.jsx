import React, { useState, useEffect, useMemo } from 'react';
import Scene from './components/Scene';

function formatTitle(title) {
  if (!title) return 'Untitled';
  let s = title.trim();
  // Check if it's perfectly duplicated (Claude sometimes repeats the first sentence)
  const half = Math.floor(s.length / 2);
  if (s.length > 10 && s.substring(0, half).trim() === s.substring(half).trim()) {
    s = s.substring(0, half).trim();
  }
  if (s.length > 50) return s.slice(0, 50) + '...';
  return s;
}

const STORAGE_KEY = 'forest_chats';
const DELETED_KEY = 'forest_deleted_chats';
const SETTINGS_KEY = 'forest_settings';

const SPECIES_META = {
  pine: { label: 'Pine', topic: 'Code' },
  cherry: { label: 'Cherry', topic: 'Personal' },
  oak: { label: 'Oak', topic: 'Learning' },
  willow: { label: 'Willow', topic: 'Creative' },
  birch: { label: 'Birch', topic: 'Misc' },
  crystal: { label: 'Crystal', topic: 'Math' },
};

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export default function ForestApp() {
  const [chats, setChats] = useState({});
  const [settings, setSettings] = useState({ enabled: true, season: 'auto', timeOfDay: 'auto' });
  const [searchQuery, setSearchQuery] = useState('');
  const [username, setUsername] = useState('Explorer');

  const hasChromeAPIs = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  useEffect(() => {
    const loadData = async () => {
      if (hasChromeAPIs) {
        try {
          const data = await chrome.storage.local.get([STORAGE_KEY, SETTINGS_KEY, 'forest_username']);
          setChats(data[STORAGE_KEY] || {});
          setSettings(prev => ({ ...prev, ...(data[SETTINGS_KEY] || {}) }));
          if (data.forest_username) setUsername(data.forest_username);
        } catch (e) {
          console.warn('[ClaudeForest] storage error', e);
        }
      }
    };
    loadData();

    if (hasChromeAPIs) {
      const listener = (changes) => {
        if (changes[STORAGE_KEY] || changes[SETTINGS_KEY] || changes['forest_username']) {
          loadData();
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, [hasChromeAPIs]);

  const activeTrees = useMemo(() => {
    return Object.values(chats).filter(c => !c.deleted).sort((a, b) => (a.messages || 0) - (b.messages || 0));
  }, [chats]);

  const [hoveredTree, setHoveredTree] = useState(null);
  const [starCount, setStarCount] = useState(null);

  useEffect(() => {
    fetch('https://api.github.com/repos/ashp15205/Claude.AI-Forest')
      .then(res => res.json())
      .then(data => {
        if (data.stargazers_count !== undefined) {
          setStarCount(data.stargazers_count);
        }
      })
      .catch(() => { });
  }, []);

  const totalMessages = useMemo(() => activeTrees.reduce((s, t) => s + (t.messages || 0), 0), [activeTrees]);
  const treeCounts = useMemo(() => {
    const counts = {};
    activeTrees.forEach(t => { counts[t.species] = (counts[t.species] || 0) + 1; });
    return counts;
  }, [activeTrees]);

  const handleSeasonChange = async (e) => {
    const newSettings = { ...settings, season: e.target.value };
    setSettings(newSettings);
    if (hasChromeAPIs) {
      try { await chrome.storage.local.set({ [SETTINGS_KEY]: newSettings }); } catch (e) { }
    }
  };

  const handleScreenshot = () => {
    const glCanvas = document.querySelector('canvas');
    if (!glCanvas) return;

    const width = glCanvas.width;
    const height = glCanvas.height;

    // Create a 2D canvas to composite the UI
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const ctx = tempCanvas.getContext('2d');

    // 1. Draw the 3D scene
    ctx.drawImage(glCanvas, 0, 0);

    // Calculate scaling ratio for high-DPI screens
    const ratio = width / window.innerWidth;
    const paddingX = 24 * ratio;
    const paddingY = 24 * ratio;

    // 2. Draw Top-Left Brand Box
    const boxW = 340 * ratio;
    const boxH = 80 * ratio;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = 'rgba(0,0,0,0.1)';
    ctx.lineWidth = 1 * ratio;
    ctx.beginPath();
    ctx.roundRect(paddingX, paddingY, boxW, boxH, 16 * ratio);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.font = `bold ${22 * ratio}px monospace`;
    ctx.fillText('AI FOREST', paddingX + 20 * ratio, paddingY + 35 * ratio);

    ctx.font = `500 ${13 * ratio}px sans-serif`;
    ctx.fillText('Your Claude conversations, grown into a forest', paddingX + 20 * ratio, paddingY + 60 * ratio);

    // 3. Draw Top-Right Tree Count
    const treesText = `${activeTrees.length} TREES`;
    ctx.font = `bold ${18 * ratio}px monospace`;
    const tw = ctx.measureText(treesText).width;
    const tBoxW = tw + 40 * ratio;
    const tBoxH = 46 * ratio;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.roundRect(width - tBoxW - paddingX, paddingY, tBoxW, tBoxH, 20 * ratio);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.fillText(treesText, width - tBoxW - paddingX + 20 * ratio, paddingY + 28 * ratio);

    // 4. Draw Forest Name (Top Center)
    if (username && username !== 'Explorer') {
      const nameText = `${username}'s Forest`;
      ctx.font = `bold ${24 * ratio}px sans-serif`;
      const nw = ctx.measureText(nameText).width;
      const nBoxW = nw + 60 * ratio;
      const nBoxH = 50 * ratio;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.beginPath();
      ctx.roundRect(width / 2 - nBoxW / 2, paddingY, nBoxW, nBoxH, 12 * ratio);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillText(nameText, width / 2 - nw / 2, paddingY + 34 * ratio);
    }

    // Download final composite
    const url = tempCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `claude-forest-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  return (
    <>
      <div className="hud-layer">
        <div className="hud-top-left">
          <div className="brand">
            <div className="brand-header">
              <span style={{fontSize: '24px', marginRight: '8px'}}>🌲</span>
              <h1>AI Forest</h1>
            </div>
            <p>Your Claude conversations, grown into a forest</p>
          </div>

          {hoveredTree && (
            <div className="global-hover-card">
              <div className="title">{formatTitle(hoveredTree.title)}</div>
            </div>
          )}
        </div>

        <div className="hud-top-right">
          <div className="horizontal-stats">
            <div className="stat"><strong>{activeTrees.length}</strong> trees</div>
          </div>

          <div className="search-box">
            <input
              type="text"
              placeholder="Search your chats by title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="hud-bottom-left">
          <p>Scroll to zoom</p>
          <p>click a tree to open the chat</p>
        </div>

        <div className="hud-bottom-right">
          <button onClick={handleScreenshot} className="github-btn" style={{ cursor: 'pointer', fontFamily: 'inherit' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
              <circle cx="12" cy="13" r="4"></circle>
            </svg>
            <span>Screenshot</span>
          </button>

          <a href="https://buymeacoffee.com/ashishp05" target="_blank" rel="noreferrer" className="bmac-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFDD00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8h1a4 4 0 0 1 0 8h-1"></path>
              <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path>
              <line x1="6" y1="1" x2="6" y2="4"></line>
              <line x1="10" y1="1" x2="10" y2="4"></line>
              <line x1="14" y1="1" x2="14" y2="4"></line>
            </svg>
            <span>Buy me a coffee</span>
          </a>

          <a href="https://github.com/ashp15205/Claude.AI-Forest" target="_blank" rel="noreferrer" className="github-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
            <span>Star on GitHub</span>
            {starCount !== null && (
              <span className="star-count">★ {starCount}</span>
            )}
          </a>
        </div>

        {activeTrees.length === 0 && (
          <div className="empty">
            <div className="empty-card">
              <h2>your forest is a sapling</h2>
              <p>open <a href="https://claude.ai" target="_blank" rel="noreferrer">claude.ai</a> and start a chat — each conversation will plant a tree here.</p>
              <p className="hint">the Forest button in the bottom-right of Claude reopens this view anytime.</p>
            </div>
          </div>
        )}
      </div>

      <Scene trees={activeTrees} searchQuery={searchQuery.toLowerCase()} settings={settings} username={username} onHover={setHoveredTree} />
    </>
  );
}
