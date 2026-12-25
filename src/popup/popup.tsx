import { render } from 'preact';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { format, formatDistanceToNow } from 'date-fns';
import { fetchChats, fetchConversation } from '../lib/claude-api';
import { buildZip } from '../lib/export-chat';
import { embedImages, generateMarkdown } from '../lib/formats';
import { ATTACHMENT_MODES, cycle, DEFAULT_SETTINGS, DEFAULT_TEMPLATE, FORMATS, loadSettings } from '../lib/settings';
import { parseFilename } from '../lib/templates';
import type { ChatSummary, Conversation, ExportSettings } from '../lib/types';
import './popup.css';

interface RecentExport {
  filename: string;
  path: string;
}

type Mode = 'single' | 'bulk';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

async function activeTabUrl(): Promise<URL | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url ? new URL(tab.url) : null; // Chrome shows the address only for claude.ai
}

async function initialMode(): Promise<Mode> {
  const { pendingBulkMode } = await chrome.storage.local.get('pendingBulkMode');
  if (pendingBulkMode) {
    await chrome.storage.local.remove('pendingBulkMode');
    return 'bulk';
  }
  return (await activeTabUrl())?.pathname.startsWith('/recents') ? 'bulk' : 'single';
}

function Popup() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [phase, setPhase] = useState<'idle' | 'exporting' | 'done'>('idle');
  const [doneAction, setDoneAction] = useState<'export' | 'copy'>('export');
  const [currentChat, setCurrentChat] = useState<Conversation | null>(null);
  const [settings, setSettings] = useState<ExportSettings>(DEFAULT_SETTINGS);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [error, setError] = useState<string | null>(null);
  const [recentExports, setRecentExports] = useState<RecentExport[]>([]);
  const [lastDownloadId, setLastDownloadId] = useState<number | null>(null);

  // Bulk mode
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClickedIndex, setLastClickedIndex] = useState<number | null>(null);
  const [bulkPhase, setBulkPhase] = useState<'idle' | 'exporting' | 'done'>('idle');
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [bulkSavedName, setBulkSavedName] = useState('');
  const [bulkSkipped, setBulkSkipped] = useState(0);

  useEffect(() => {
    void loadSettings().then((stored) => {
      setSettings(stored.settings);
      setTemplate(stored.template);
    });
    void loadRecentExports();
    void initialMode().then(setMode);
  }, []);

  useEffect(() => {
    if (mode === 'bulk' && chats.length === 0 && !loadingChats) void loadChats();
    if (mode === 'single' && !currentChat) void loadCurrentChat();
  }, [mode]);

  // Auto-reset the single-mode "done" panel after a few seconds
  useEffect(() => {
    if (phase !== 'done') return;
    const timer = setTimeout(() => setPhase('idle'), 4000);
    return () => clearTimeout(timer);
  }, [phase]);

  async function loadRecentExports() {
    const result = await chrome.storage.local.get('recentExports');
    if (Array.isArray(result.recentExports)) {
      setRecentExports(result.recentExports as RecentExport[]);
    }
  }

  function pushRecentExport(entry: RecentExport) {
    setRecentExports((prev) => {
      const next = [entry, ...prev.filter((r) => r.filename !== entry.filename)].slice(0, 6);
      chrome.storage.local.set({ recentExports: next });
      return next;
    });
  }

  async function loadCurrentChat() {
    setError(null);
    try {
      const url = await activeTabUrl();
      const id = url?.hostname === 'claude.ai' && url.pathname.match(/^\/chat\/([a-f0-9-]+)/)?.[1];
      if (id) setCurrentChat(await fetchConversation(id));
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the chat'));
    }
  }

  async function loadChats() {
    setLoadingChats(true);
    setError(null);
    try {
      setChats(await fetchChats());
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the chats'));
    } finally {
      setLoadingChats(false);
    }
  }

  function updateSetting<K extends keyof ExportSettings>(key: K, value: ExportSettings[K]) {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    chrome.storage.sync.set({ settings: updated });
  }

  function downloadBlob(blob: Blob, name: string): Promise<number> {
    const url = URL.createObjectURL(blob);
    return new Promise<number>((resolve, reject) => {
      chrome.downloads.download({ url, filename: name, saveAs: false }, (id: number | undefined) => {
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        if (chrome.runtime.lastError || !id) {
          reject(new Error(chrome.runtime.lastError?.message || 'Download failed'));
        } else {
          resolve(id);
        }
      });
    });
  }

  async function handleExport() {
    if (!currentChat) return;
    setPhase('exporting');
    try {
      // The export renames attachments, so it gets its own copy
      const zipName = `${currentChat.slug}.zip`;
      const blob = await buildZip([structuredClone(currentChat)], settings, template);
      const id = await downloadBlob(blob, `claude/${zipName}`);
      setLastDownloadId(id);
      pushRecentExport({ filename: zipName, path: `Downloads/claude/${zipName}` });
      setError(null);
      setDoneAction('export');
      setPhase('done');
    } catch (e) {
      setError(errorMessage(e, 'Export failed'));
      setPhase('idle');
    }
  }

  async function handleCopy() {
    if (!currentChat) return;
    try {
      if (settings.attachments === 'embed') {
        await embedImages(currentChat);
      }
      await navigator.clipboard.writeText(generateMarkdown(currentChat, settings));
      setError(null);
      setDoneAction('copy');
      setPhase('done');
    } catch {
      setError('Copy failed');
    }
  }

  function showInFolder() {
    if (lastDownloadId != null) chrome.downloads.show(lastDownloadId);
  }

  // ---- Bulk selection helpers ----
  function toggleAt(index: number, shiftKey: boolean) {
    const chat = chats[index];
    setSelected((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIndex != null) {
        const [lo, hi] = [Math.min(lastClickedIndex, index), Math.max(lastClickedIndex, index)];
        for (let i = lo; i <= hi; i++) {
          next.add(chats[i].uuid);
        }
      } else if (next.has(chat.uuid)) {
        next.delete(chat.uuid);
      } else {
        next.add(chat.uuid);
      }
      return next;
    });
    setLastClickedIndex(index);
  }

  function selectAll() {
    setSelected((prev) => {
      const allSelected = prev.size === chats.length && chats.length > 0;
      if (allSelected) return new Set();
      return new Set(chats.map((chat) => chat.uuid));
    });
  }

  const allSelected = chats.length > 0 && selected.size === chats.length;

  async function handleBulkExport() {
    const chosen = chats.filter((c) => selected.has(c.uuid));
    if (chosen.length === 0) return;
    setBulkPhase('exporting');
    setBulkProgress({ current: 0, total: chosen.length });
    setBulkSkipped(0);
    try {
      const conversations: Conversation[] = [];
      let skipped = 0;
      for (let i = 0; i < chosen.length; i++) {
        setBulkProgress({ current: i + 1, total: chosen.length });
        // One bad chat (empty conversation, transient rate-limit) must not abort
        // the whole batch — skip it and keep going.
        try {
          conversations.push(await fetchConversation(chosen[i].uuid));
        } catch {
          skipped++;
        }
        // Space requests out so a large batch doesn't trip Claude's rate limiter.
        if (i < chosen.length - 1) await new Promise((r) => setTimeout(r, 200));
      }
      if (conversations.length === 0) {
        setError('No conversations could be exported (all were empty or unavailable)');
        setBulkPhase('idle');
        return;
      }
      const zipName = `claude-chats-${format(new Date(), 'yyyy-MM-dd')}.zip`;
      const blob = await buildZip(conversations, settings, template);
      const id = await downloadBlob(blob, `claude/${zipName}`);
      setLastDownloadId(id);
      pushRecentExport({ filename: zipName, path: `Downloads/claude/${zipName}` });
      setBulkSavedName(zipName);
      setBulkSkipped(skipped);
      setBulkPhase('done');
    } catch (e) {
      setError(errorMessage(e, 'Bulk export failed'));
      setBulkPhase('idle');
    }
  }

  // Group sorted chats by "MMM yyyy" for the bulk list
  const groups = useMemo(() => {
    const out: Array<{ label: string; items: Array<{ chat: ChatSummary; index: number }> }> = [];
    chats.forEach((chat, index) => {
      const label = format(chat.date, 'MMM yyyy').toUpperCase();
      let g = out[out.length - 1];
      if (!g || g.label !== label) {
        g = { label, items: [] };
        out.push(g);
      }
      g.items.push({ chat, index });
    });
    return out;
  }, [chats]);

  const headerStatus =
    mode === 'bulk'
      ? `${chats.length} chats found`
      : currentChat
      ? 'chat detected'
      : 'no chat';

  return (
    <div class="popup">
      <header class="header">
        <span class="logo"><span class="dot"></span>chatdown</span>
        <span class="status">{headerStatus}</span>
      </header>

      <div class="mode-switch">
        <button class={`mode-btn ${mode === 'single' ? 'active' : ''}`} onClick={() => setMode('single')}>
          this chat
        </button>
        <button class={`mode-btn ${mode === 'bulk' ? 'active' : ''}`} onClick={() => setMode('bulk')}>
          all chats
        </button>
      </div>

      {mode === 'single' && (
        <main class="content">
          {phase === 'done' ? (
            <div class="saved-panel">
              <div class="success-check">✓</div>
              <span class="saved-text">{doneAction === 'export' ? 'Saved' : 'Copied'}</span>
              {doneAction === 'export' && recentExports[0] && (
                <>
                  <span class="filename">{recentExports[0].filename}</span>
                  <span class="path">Downloads / claude /</span>
                  <div class="buttons saved-buttons">
                    <button class="btn-secondary" onClick={showInFolder} disabled={lastDownloadId == null}>
                      Show in folder
                    </button>
                    <button class="btn-secondary" onClick={handleExport}>Export again</button>
                  </div>
                </>
              )}
            </div>
          ) : phase === 'exporting' ? (
            <div class="export-state exporting">
              <span class="progress-text">writing …</span>
              <div class="progress-bar indeterminate"></div>
            </div>
          ) : (
            <div class="single-mode">
              {error && (
                <div class="error-state">
                  <span class="error-message">{error}</span>
                  <button class="btn-dismiss" onClick={() => setError(null)}>dismiss</button>
                </div>
              )}
              {currentChat ? (
                <>
                  <h2>{currentChat.title}</h2>
                  <p class="meta">
                    {currentChat.messages.length} messages · started{' '}
                    {formatDistanceToNow(currentChat.date, { addSuffix: true })}
                  </p>

                  <div class="chips">
                    <button class="chip" onClick={() => updateSetting('thinking', !settings.thinking)}>
                      thinking: {settings.thinking ? 'on' : 'off'}
                    </button>
                    <button class="chip" onClick={() => updateSetting('attachments', cycle(ATTACHMENT_MODES, settings.attachments))}>
                      attachments: {settings.attachments}
                    </button>
                    <button class="chip chip-accent" onClick={() => updateSetting('format', cycle(FORMATS, settings.format))}>
                      format: {settings.format}
                    </button>
                  </div>
                  <p class="hint">click a chip to cycle its value</p>

                  <div class="filename">→ {parseFilename(template, currentChat)}</div>

                  <div class="buttons">
                    <button class="btn-primary" onClick={handleExport}>Export</button>
                    <button class="btn-secondary btn-copy" onClick={handleCopy}>copy</button>
                  </div>

                  {recentExports.length > 0 && (
                    <div class="recent">
                      <p class="section-label">recent</p>
                      {recentExports.slice(0, 4).map((r) => (
                        <div class="recent-item" title={r.path}>
                          <span class="recent-check">✓</span> {r.filename}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div class="empty-state">
                  {!error && <p>Open a Claude.ai conversation to export</p>}
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {mode === 'bulk' && (
        <main class="content bulk-mode">
          {bulkPhase === 'done' ? (
            <div class="saved-panel">
              <div class="success-check">✓</div>
              <span class="saved-text">Saved</span>
              <span class="filename">{bulkSavedName}</span>
              <span class="path">Downloads / claude /</span>
              {bulkSkipped > 0 && (
                <span class="skipped-note">
                  {bulkSkipped} chat{bulkSkipped > 1 ? 's' : ''} skipped (empty or unavailable)
                </span>
              )}
              <div class="buttons saved-buttons">
                <button class="btn-secondary" onClick={showInFolder} disabled={lastDownloadId == null}>
                  Show in folder
                </button>
                <button class="btn-secondary" onClick={() => setBulkPhase('idle')}>back</button>
              </div>
            </div>
          ) : bulkPhase === 'exporting' ? (
            <div class="export-state exporting">
              <span class="progress-text">
                fetching {bulkProgress.current} / {bulkProgress.total} …
              </span>
              <div class="progress-bar indeterminate"></div>
            </div>
          ) : (
            <>
              <div class="bulk-controls">
                <span class="hint bulk-hint">click to select · shift-click for range</span>
                <button class="select-all-btn" onClick={selectAll} disabled={chats.length === 0}>
                  {allSelected ? 'unselect all' : 'select all'}
                </button>
              </div>
              {loadingChats ? (
                <p class="note">loading chats …</p>
              ) : chats.length === 0 ? (
                <p class="note">{error ?? 'no chats found'}</p>
              ) : (
                <div class="chat-list">
                  {groups.map((group) => (
                    <>
                      <p class="group-label">{group.label}</p>
                      {group.items.map(({ chat, index }) => {
                        const isSel = selected.has(chat.uuid);
                        return (
                          <div
                            class={`chat-row ${isSel ? 'selected' : ''}`}
                            onClick={(e) => toggleAt(index, (e as MouseEvent).shiftKey)}
                          >
                            <span class="mark">{isSel ? '☑' : '☐'}</span>
                            <span class="slug">{chat.title}</span>
                                            <span class="date">{format(chat.date, 'MMM dd').toLowerCase()}</span>
                          </div>
                        );
                      })}
                    </>
                  ))}
                </div>
              )}

              {error && chats.length > 0 && <p class="note">{error}</p>}
              <div class="bulk-footer">
                <span class="selection-info">
                  {selected.size} selected
                </span>
                <button class="format-chip" onClick={() => updateSetting('format', cycle(FORMATS, settings.format))}>
                  format: {settings.format}
                </button>
                <button
                  class={`btn-export ${selected.size === 0 ? 'disabled' : ''}`}
                  onClick={handleBulkExport}
                  disabled={selected.size === 0}
                >
                  export
                </button>
              </div>
            </>
          )}
        </main>
      )}

    </div>
  );
}

render(<Popup />, document.getElementById('root')!);
