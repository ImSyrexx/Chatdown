import { format as formatDate } from 'date-fns';
import type { Attachment, Conversation, ExportFormat, ExportSettings, Message } from './types';

/** Path of a saved attachment, relative to the .md file. */
export function attachmentPath(attachment: Attachment): string {
  return `files/${attachment.fileName}`;
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Download images for the embed mode. Call it before generateMarkdown. */
export async function embedImages(conversation: Conversation): Promise<void> {
  for (const attachment of conversation.messages.flatMap((message) => message.attachments)) {
    if (attachment.dataUri || !attachment.url || attachment.kind !== 'image') continue;
    try {
      const response = await fetch(attachment.url, { credentials: 'include' });
      if (response.ok) attachment.dataUri = await blobToDataUri(await response.blob());
    } catch {
      // The Markdown shows the file name instead
    }
  }
}

export function generateMarkdown(conversation: Conversation, settings: ExportSettings): string {
  const messages = conversation.messages
    .map((message) => formatMessage(message, settings))
    .filter(Boolean)
    .join('\n\n');
  return `${settings.frontmatter ? formatFrontmatter(conversation) : ''}${messages}\n`;
}

function formatFrontmatter({ title, date, messages }: Conversation): string {
  // A JSON string is also a valid YAML string, so any title is safe
  return `---
title: ${JSON.stringify(title)}
date: ${formatDate(date, 'yyyy-MM-dd')}
messages: ${messages.length}
tags: [claude, chat]
---

`;
}

function formatMessage(message: Message, settings: ExportSettings): string {
  const parts = message.blocks
    .filter((block) => block.type === 'text' || settings.thinking)
    .map((block) => (block.type === 'text' ? block.text : formatThinking(block.text, settings.format)));
  if (settings.attachments !== 'skip') {
    parts.push(...message.attachments.map((attachment) => formatAttachment(attachment, settings)));
  }
  if (parts.length === 0) return '';
  return [message.role === 'human' ? '**Human:**' : '**Claude:**', ...parts].join('\n\n');
}

function formatThinking(text: string, format: ExportFormat): string {
  const quote = `> ${text.replace(/\n/g, '\n> ')}`;
  return format === 'obsidian' ? `> [!note]- Thinking\n${quote}` : quote;
}

/** The fence must be longer than any run of backticks inside the text. */
function codeBlock(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

function formatAttachment(attachment: Attachment, { format, attachments }: ExportSettings): string {
  const { fileName, kind, text, url, dataUri } = attachment;
  if (attachments === 'embed') {
    if (dataUri) return `![${fileName}](${dataUri})`;
    if (text) return `**File: ${fileName}**\n\n${codeBlock(text)}`;
    return `📎 ${fileName}`;
  }
  if (!url && !text) return `📎 ${fileName}`;

  const path = attachmentPath(attachment);
  if (format === 'obsidian') return kind === 'image' ? `![[${path}]]` : `📎 [[${path}]]`;
  return kind === 'image' ? `![${fileName}](<${path}>)` : `📎 [${fileName}](<${path}>)`;
}
