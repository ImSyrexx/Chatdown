import { render } from 'preact';
import { useState } from 'preact/hooks';
import { fetchConversation } from '../lib/claude-api';
import { buildZip } from '../lib/export-chat';
import { embedImages, generateMarkdown } from '../lib/formats';
import { loadSettings } from '../lib/settings';
import './pill.css';

function currentChatId(): string | null {
  return window.location.pathname.match(/^\/chat\/([a-f0-9-]+)/)?.[1] ?? null;
}

function Pill() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 2000);
  };

  const handleExport = async () => {
    setMenuOpen(false);
    const id = currentChatId();
    if (!id) {
      showToast('Open a chat first');
      return;
    }
    try {
      const { settings, template } = await loadSettings();
      const chat = await fetchConversation(id);
      const blob = await buildZip([chat], settings, template);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${chat.slug}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast('✓ Saved chat');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Export failed');
    }
  };

  const handleCopy = async () => {
    setMenuOpen(false);
    const id = currentChatId();
    if (!id) {
      showToast('Open a chat first');
      return;
    }
    try {
      const { settings } = await loadSettings();
      const chat = await fetchConversation(id);
      if (settings.attachments === 'embed') {
        await embedImages(chat);
      }
      await navigator.clipboard.writeText(generateMarkdown(chat, settings));
      showToast('✓ Copied markdown');
    } catch (error) {
      showToast('Copy failed');
    }
  };

  const handleAllChats = () => {
    setMenuOpen(false);
    chrome.runtime.sendMessage({ type: 'open-popup-bulk-mode' });
  };

  return (
    <div class="pill-container">
      {menuOpen && (
        <div class="pill-menu">
          <button class="menu-item" onClick={handleExport}>Export chat</button>
          <button class="menu-item" onClick={handleCopy}>Copy markdown</button>
          <button class="menu-item" onClick={handleAllChats}>
            <span>All chats…</span>
            <span class="menu-key">→</span>
          </button>
          <button class="menu-item menu-close" onClick={() => setMenuOpen(false)}>
            close
          </button>
        </div>
      )}

      <button
        class="pill-button"
        onClick={() => setMenuOpen(!menuOpen)}
        title="Chatdown"
      >
        .md
      </button>

      {toast && <div class="toast">{toast}</div>}
    </div>
  );
}

export function injectPill() {
  if (!document.body) return;
  if (document.getElementById('chatdown-pill-root')) return;

  const container = document.createElement('div');
  container.id = 'chatdown-pill-root';
  document.body.appendChild(container);
  render(<Pill />, container);
}
