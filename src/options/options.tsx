import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { ATTACHMENT_MODES, cycle, DEFAULT_SETTINGS, DEFAULT_TEMPLATE, FORMATS, loadSettings } from '../lib/settings';
import { parseFilename } from '../lib/templates';
import type { ExportSettings } from '../lib/types';
import './options.css';

const TOKENS = ['date', 'time', 'title', 'model'];
const EXAMPLES = [
  { slug: 'rate-limiter-design', date: new Date(2026, 6, 4, 14, 30), model: 'claude' },
  { slug: 'flaky-playwright-test', date: new Date(2026, 6, 3, 9, 12), model: 'claude' },
];

function Options() {
  const [settings, setSettings] = useState<ExportSettings>(DEFAULT_SETTINGS);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);

  useEffect(() => {
    void loadSettings().then((stored) => {
      setSettings(stored.settings);
      setTemplate(stored.template);
    });
  }, []);

  const change = <K extends keyof ExportSettings>(key: K, value: ExportSettings[K]) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    void chrome.storage.sync.set({ settings: next });
  };

  const changeTemplate = (value: string) => {
    setTemplate(value);
    void chrome.storage.sync.set({ template: value });
  };

  const appendToken = (token: string) =>
    changeTemplate(`${template.replace(/\.md$/i, '')}-{${token}}.md`);

  return (
    <div class="options">
      <h1>Defaults</h1>

      <div class="setting-row">
        <span class="label">format</span>
        <div class="cycle-control">
          <button onClick={() => change('format', cycle(FORMATS, settings.format, -1))}>‹</button>
          <span class="value">{settings.format}</span>
          <button onClick={() => change('format', cycle(FORMATS, settings.format, 1))}>›</button>
        </div>
      </div>

      <div class="setting-row">
        <span class="label">thinking_blocks</span>
        <div class="cycle-control">
          <button onClick={() => change('thinking', !settings.thinking)}>‹</button>
          <span class="value">{settings.thinking ? 'include' : 'exclude'}</span>
          <button onClick={() => change('thinking', !settings.thinking)}>›</button>
        </div>
      </div>

      <div class="setting-row">
        <span class="label">attachments</span>
        <div class="cycle-control">
          <button onClick={() => change('attachments', cycle(ATTACHMENT_MODES, settings.attachments, -1))}>‹</button>
          <span class="value">{settings.attachments}</span>
          <button onClick={() => change('attachments', cycle(ATTACHMENT_MODES, settings.attachments, 1))}>›</button>
        </div>
      </div>

      <div class="setting-row">
        <span class="label">frontmatter</span>
        <div class="cycle-control">
          <button onClick={() => change('frontmatter', !settings.frontmatter)}>‹</button>
          <span class="value">{settings.frontmatter ? 'on' : 'off'}</span>
          <button onClick={() => change('frontmatter', !settings.frontmatter)}>›</button>
        </div>
      </div>

      <div class="setting-row filename-section">
        <span class="label">filename</span>
        <input
          type="text"
          value={template}
          onInput={(e) => changeTemplate((e.target as HTMLInputElement).value)}
          class="filename-input"
        />
        <div class="tokens">
          {TOKENS.map((t) => (
            <button class="token-chip" onClick={() => appendToken(t)}>{`{${t}}`}</button>
          ))}
        </div>
        {EXAMPLES.map((example) => (
          <div class="preview">→ {parseFilename(template, example)}</div>
        ))}
      </div>

      <div class="setting-row static">
        <span class="label">all_chats_archive</span>
        <span class="value">claude-chats-{'{date}'}.zip</span>
      </div>

      <p class="options-hint">‹ › to cycle · click a token to append it</p>
    </div>
  );
}

render(<Options />, document.getElementById('root')!);
