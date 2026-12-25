import JSZip from 'jszip';
import { attachmentPath, embedImages, generateMarkdown } from './formats';
import { parseFilename } from './templates';
import type { Attachment, Conversation, ExportSettings } from './types';

/** Add -2, -3… before the extension. Windows and macOS ignore the letter case in names. */
function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  let result = name;
  for (let n = 2; used.has(result.toLowerCase()); n++) result = `${stem}-${n}${extension}`;
  used.add(result.toLowerCase());
  return result;
}

function safeName(name: string): string {
  return name.replace(/[<>:"/\\|?*[\]\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'attachment';
}

async function download(attachment: Attachment): Promise<ArrayBuffer | null> {
  try {
    const response = await fetch(attachment.url!, { credentials: 'include' });
    if (!response.ok) return null;
    // Claude may return only a picture of the first page instead of the document
    const type = response.headers.get('content-type') ?? '';
    if (attachment.kind === 'document' && type.startsWith('image/')) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  }
}

/** Save the files and rename the attachments, so that the links in Markdown match. */
async function addFiles(zip: JSZip, conversation: Conversation, usedNames: Set<string>): Promise<void> {
  const saved = new Map<string, string>(); // the same file can appear in several messages
  for (const attachment of conversation.messages.flatMap((message) => message.attachments)) {
    if (!attachment.url && !attachment.text) continue;
    const key = attachment.url ?? `${attachment.fileName}\n${attachment.text}`;
    const existing = saved.get(key);
    if (existing) {
      attachment.fileName = existing;
      continue;
    }
    const content = attachment.text ?? (await download(attachment));
    if (content === null) {
      attachment.url = undefined; // the Markdown shows the name without a broken link
      continue;
    }
    attachment.fileName = uniqueName(safeName(attachment.fileName), usedNames);
    saved.set(key, attachment.fileName);
    zip.file(attachmentPath(attachment), content);
  }
}

/**
 * Build an archive with one .md file per conversation and a shared files/ folder.
 * It uses no extension APIs, so both the popup and the content script can call it.
 */
export async function buildZip(
  conversations: Conversation[],
  settings: ExportSettings,
  template: string
): Promise<Blob> {
  const zip = new JSZip();
  const usedMarkdownNames = new Set<string>();
  const usedFileNames = new Set<string>();
  for (const conversation of conversations) {
    if (settings.attachments === 'embed') await embedImages(conversation);
    if (settings.attachments === 'links') await addFiles(zip, conversation, usedFileNames);
    const name = uniqueName(parseFilename(template, conversation), usedMarkdownNames);
    zip.file(name, generateMarkdown(conversation, settings));
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
