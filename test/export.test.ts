import JSZip from 'jszip';
import { afterEach, expect, test, vi } from 'vitest';
import { parseConversation } from '../src/lib/claude-api';
import { buildZip } from '../src/lib/export-chat';
import { generateMarkdown } from '../src/lib/formats';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { generateSlug, parseFilename } from '../src/lib/templates';

const chat = (messages: object[], extra: object = {}) =>
  parseConversation({ name: 'Demo', created_at: '2026-07-04T12:00:00Z', chat_messages: messages, ...extra });
const human = (text: string, extra: object = {}) => ({ sender: 'human', content: [{ type: 'text', text }], ...extra });

async function unzip(...args: Parameters<typeof buildZip>) {
  const zip = await JSZip.loadAsync(await (await buildZip(...args)).arrayBuffer());
  const files: Record<string, string> = {};
  for (const entry of Object.values(zip.files)) if (!entry.dir) files[entry.name] = await entry.async('string');
  return files;
}

afterEach(() => vi.unstubAllGlobals());

test('file names keep Cyrillic titles and drop forbidden characters', () => {
  expect(generateSlug('Привіт, світ!')).toBe('привіт-світ');
  expect(generateSlug('???')).toBe('untitled');
  const data = { slug: 'demo', date: new Date(2026, 6, 4, 9, 5), model: 'claude' };
  expect(parseFilename('{date} {time}/{title}.md', data)).toBe('2026-07-04-0905demo.md');
  expect(parseFilename('{unknown}', data)).toBe('demo.md');
});

test('only the visible branch of an edited conversation is exported', () => {
  const messages = [
    human('old', { uuid: 'a', parent_message_uuid: 'root' }),
    human('new', { uuid: 'b', parent_message_uuid: 'root' }),
    { uuid: 'c', parent_message_uuid: 'b', sender: 'assistant', text: 'answer' },
  ];
  const texts = (extra?: object) => chat(messages, extra).messages.map((message) => message.blocks[0].text);
  expect(texts({ current_leaf_message_uuid: 'c' })).toEqual(['new', 'answer']);
  expect(texts()).toEqual(['old', 'new', 'answer']);
});

test('thinking is a separate callout and is off by default', () => {
  const conversation = chat([
    { sender: 'assistant', content: [{ type: 'thinking', thinking: 'a\nb' }, { type: 'text', text: 'Done [thinking]' }] },
  ]);
  const settings = { ...DEFAULT_SETTINGS, frontmatter: false };
  expect(generateMarkdown(conversation, settings)).toBe('**Claude:**\n\nDone [thinking]\n');
  expect(generateMarkdown(conversation, { ...settings, thinking: true })).toBe(
    '**Claude:**\n\n> [!note]- Thinking\n> a\n> b\n\nDone [thinking]\n'
  );
});

test('a title with special characters is valid YAML', () => {
  expect(generateMarkdown(chat([human('Hi')], { name: 'Fix: "a" # b' }), DEFAULT_SETTINGS)).toContain(
    'title: "Fix: \\"a\\" # b"\n'
  );
});

test('embedded text cannot close its code block', () => {
  const conversation = chat([human('See', { attachments: [{ file_name: 'a.md', extracted_content: '```js\n```' }] })]);
  expect(generateMarkdown(conversation, { ...DEFAULT_SETTINGS, attachments: 'embed' })).toContain(
    '````\n```js\n```\n````'
  );
});

test('files with the same name are all saved and linked', async () => {
  const upload = (text: string) => ({ attachments: [{ file_name: 'notes.txt', extracted_content: text }] });
  const files = await unzip(
    [chat([human('1', upload('one')), human('2', upload('two'))]), chat([human('3', upload('three'))])],
    DEFAULT_SETTINGS,
    '{title}'
  );
  expect(Object.keys(files).sort()).toEqual([
    'demo-2.md', 'demo.md', 'files/notes-2.txt', 'files/notes-3.txt', 'files/notes.txt',
  ]);
  expect(files['files/notes-2.txt']).toBe('two');
  expect(files['demo.md']).toContain('[[files/notes-2.txt]]');
});

test('files written by Claude have their final text', async () => {
  const tool = (name: string, input: object) => ({ type: 'tool_use', name, input: { path: '/out/a.js', ...input } });
  const content = [
    { type: 'text', text: 'Ready' },
    tool('create_file', { file_text: 'price' }),
    tool('str_replace', { old_str: 'price', new_str: '$& = $1' }),
  ];
  const files = await unzip([chat([{ sender: 'assistant', content }])], DEFAULT_SETTINGS, '{title}');
  expect(files['files/a.js']).toBe('$& = $1');
});

test('a file that cannot be downloaded has no broken link', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    url.endsWith('/ok') ? new Response('image') : new Response('', { status: 404 })
  );
  const image = (name: string, path: string) => ({ file_name: name, file_uuid: name, file_kind: 'image', preview_url: path });
  const files = await unzip(
    [chat([human('Look', { files_v2: [image('ok.png', '/api/org/files/1/ok'), image('lost.png', '/api/org/files/2/lost')] })])],
    DEFAULT_SETTINGS,
    '{title}'
  );
  expect(files['files/ok.png']).toBe('image');
  expect(files['demo.md']).toContain('![[files/ok.png]]\n\n📎 lost.png');
});

test('only files of claude.ai are downloaded', () => {
  const urls = [
    'https://example.com/api/org/files/1/preview', '//example.com/api/files/1', 'http://claude.ai/api/org/files/1',
    '/api/organizations', '/api/org/files/../../organizations', 'https://[', '/api/org/files/1/preview',
  ];
  const content = [{ type: 'tool_result', content: urls.map((url, i) => ({ file_name: `${i}.png`, preview_url: url })) }];
  const [message] = chat([{ sender: 'assistant', content }]).messages;
  expect(message.attachments.map((file) => file.url)).toEqual(['https://claude.ai/api/org/files/1/preview']);
});
