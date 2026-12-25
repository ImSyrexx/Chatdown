import type { AttachmentMode, ExportFormat, ExportSettings } from './types';

export const FORMATS: ExportFormat[] = ['standard', 'obsidian', 'notion'];
export const ATTACHMENT_MODES: AttachmentMode[] = ['links', 'embed', 'skip'];

export const DEFAULT_TEMPLATE = '{date}-{title}.md';
export const DEFAULT_SETTINGS: ExportSettings = {
  format: 'obsidian',
  thinking: false,
  attachments: 'links',
  frontmatter: true,
};

export async function loadSettings(): Promise<{ settings: ExportSettings; template: string }> {
  const stored = await chrome.storage.sync.get(['settings', 'template']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(stored.settings as Partial<ExportSettings> | undefined) },
    template: (stored.template as string | undefined) || DEFAULT_TEMPLATE,
  };
}

export function cycle<T>(list: T[], current: T, step: 1 | -1 = 1): T {
  return list[(list.indexOf(current) + step + list.length) % list.length];
}
