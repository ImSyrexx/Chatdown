export interface Attachment {
  fileName: string;
  kind: 'document' | 'image';
  text?: string; // text of an uploaded document or of a file that Claude wrote
  url?: string; // address of an uploaded file
  dataUri?: string; // downloaded image, for the embed mode
}

export interface MessageBlock {
  type: 'text' | 'thinking';
  text: string;
}

export interface Message {
  role: 'human' | 'claude';
  blocks: MessageBlock[];
  attachments: Attachment[];
}

export interface Conversation {
  title: string;
  slug: string;
  date: Date;
  model: string;
  messages: Message[];
}

export interface ChatSummary {
  uuid: string;
  title: string;
  date: Date;
}

export type ExportFormat = 'standard' | 'obsidian' | 'notion';
export type AttachmentMode = 'links' | 'embed' | 'skip';

export interface ExportSettings {
  format: ExportFormat;
  thinking: boolean;
  attachments: AttachmentMode;
  frontmatter: boolean;
}
