import { generateSlug } from './templates';
import type { Attachment, ChatSummary, Conversation, Message, MessageBlock } from './types';

// The web API of claude.ai has no public description, so its responses are parsed with care
type Json = any;

const BASE_URL = 'https://claude.ai';

let cachedOrgId: string | null = null;

async function request(path: string): Promise<Json> {
  const response = await fetch(`${BASE_URL}/api/${path}`, { credentials: 'include' });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Sign in to Claude.ai and try again');
  }
  if (!response.ok) throw new Error(`Claude.ai returned an error (${response.status})`);
  return response.json();
}

async function getOrganizationId(): Promise<string> {
  if (cachedOrgId) return cachedOrgId;
  const organizations = await request('organizations');
  if (!Array.isArray(organizations) || organizations.length === 0) {
    throw new Error('Sign in to Claude.ai and try again');
  }
  const organization =
    organizations.find((item: Json) => item.capabilities?.includes('chat')) ?? organizations[0];
  cachedOrgId = organization.uuid as string;
  return cachedOrgId;
}

export async function fetchConversation(id: string): Promise<Conversation> {
  const organization = await getOrganizationId();
  return parseConversation(
    await request(
      `organizations/${organization}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`
    )
  );
}

/** All conversations, the newest first. */
export async function fetchChats(): Promise<ChatSummary[]> {
  const chats = await request(`organizations/${await getOrganizationId()}/chat_conversations`);
  if (!Array.isArray(chats)) throw new Error('Claude.ai returned an unexpected response');
  return chats
    .map((chat: Json) => ({
      uuid: chat.uuid,
      title: chat.name || 'Untitled',
      date: new Date(chat.updated_at || chat.created_at || Date.now()),
    }))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
}

export function parseConversation(data: Json): Conversation {
  const rawMessages = activeBranch(data.chat_messages ?? [], data.current_leaf_message_uuid);
  const messages = rawMessages
    .map(parseMessage)
    .filter((message) => message.blocks.length > 0 || message.attachments.length > 0);
  if (messages.length === 0) throw new Error('This conversation has no messages');

  const lastAnswer = messages.filter((message) => message.role === 'claude').pop();
  lastAnswer?.attachments.push(...rebuildWrittenFiles(rawMessages));

  const title = data.name || 'Untitled chat';
  return {
    title,
    slug: generateSlug(title),
    date: new Date(data.created_at || Date.now()),
    model: data.model || 'claude',
    messages,
  };
}

/** Editing a message creates a new branch. Keep only the one that the user sees. */
function activeBranch(messages: Json[], leafId?: string): Json[] {
  if (!leafId) return messages;
  const byId = new Map(messages.map((message) => [message.uuid, message]));
  const branch: Json[] = [];
  for (let message = byId.get(leafId); message; message = byId.get(message.parent_message_uuid)) {
    byId.delete(message.uuid); // protects from a loop
    branch.unshift(message);
  }
  return branch.length > 0 ? branch : messages;
}

function parseMessage(raw: Json): Message {
  const blocks: MessageBlock[] = [];
  for (const block of Array.isArray(raw.content) ? raw.content : []) {
    const text = (block.type === 'thinking' ? block.thinking : block.type === 'text' && block.text) || '';
    if (text.trim()) blocks.push({ type: block.type, text: text.trim() });
  }
  if (blocks.length === 0 && raw.text?.trim()) blocks.push({ type: 'text', text: raw.text.trim() });

  return { role: raw.sender === 'human' ? 'human' : 'claude', blocks, attachments: parseAttachments(raw) };
}

/** Replay the tool calls to get the final text of the files that Claude wrote. */
function rebuildWrittenFiles(messages: Json[]): Attachment[] {
  const files = new Map<string, string>();
  for (const block of messages.flatMap((message) => (Array.isArray(message.content) ? message.content : []))) {
    if (block.type !== 'tool_use' || typeof block.input?.path !== 'string') continue;
    const { path, file_text: text, old_str: before, new_str: after } = block.input;
    if (block.name === 'create_file' && typeof text === 'string') files.set(path, text);
    const current = files.get(path);
    if (block.name === 'str_replace' && current !== undefined && typeof before === 'string') {
      files.set(path, current.replace(before, () => after ?? ''));
    }
  }
  return [...files].map(([path, text]) => ({
    fileName: path.split('/').pop() || 'file',
    kind: 'document',
    text,
  }));
}

function parseAttachments(raw: Json): Attachment[] {
  const result: Attachment[] = (raw.attachments ?? []).map((item: Json) => ({
    fileName: item.file_name || 'attachment.txt',
    kind: 'document',
    text: item.extracted_content || undefined,
  }));

  const seen = new Set<string>();
  const add = (file: Json) => {
    const url = fileUrl(file);
    const key = file.file_uuid || url || file.file_name;
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push({
      fileName: file.file_name || file.file_uuid || 'file',
      kind: file.file_kind === 'image' ? 'image' : 'document',
      url,
    });
  };
  for (const file of [...(raw.files_v2 ?? []), ...(raw.files ?? [])]) add(file);
  visitObjects(raw.content, (node) => {
    if ((node.file_kind || node.file_name || node.file_uuid) && fileUrl(node)) add(node);
  });
  return result;
}

/** Files that Claude made can be deep inside the tool results. */
function visitObjects(node: Json, visit: (node: Json) => void, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 8) return;
  if (node.type === 'tool_use') return; // input of a tool, not a file
  if (!Array.isArray(node)) visit(node);
  for (const child of Object.values(node)) visitObjects(child, visit, depth + 1);
}

function fileUrl(file: Json): string | undefined {
  const path =
    file.document_asset?.url ||
    file.preview_url ||
    file.preview_asset?.url ||
    file.thumbnail_url ||
    file.thumbnail_asset?.url;
  if (typeof path !== 'string') return undefined;
  try {
    // Tool results can contain text from other sites, so accept only files of claude.ai
    const url = new URL(path, BASE_URL);
    return url.origin === BASE_URL && /^\/api\/(.+\/)?files\//.test(url.pathname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
