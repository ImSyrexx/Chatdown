import { format } from 'date-fns';
import type { Conversation } from './types';

/** Lowercase title for file names. Keeps letters of every alphabet. */
export function generateSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
    .replace(/[\s-]+/g, '-');
  return [...slug].slice(0, 50).join('').replace(/^-|-$/g, '') || 'untitled';
}

export function parseFilename(
  template: string,
  { slug, date, model }: Pick<Conversation, 'slug' | 'date' | 'model'>
): string {
  const tokens: Record<string, string> = {
    date: format(date, 'yyyy-MM-dd'),
    time: format(date, 'HHmm'),
    title: slug,
    model: model.toLowerCase(),
  };
  const name = template
    .replace(/\.md$/i, '')
    .replace(/{(\w+)}/g, (_match, token: string) => tokens[token] ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 200);
  return `${name || slug}.md`;
}
