# Chatdown

A Chrome extension that exports Claude.ai conversations to Markdown, one at a time or in bulk.

![Export of one chat, export of many chats, and settings](docs/screenshot.png)

The screenshot uses demo data.

## Features

- Export the open chat from the toolbar popup or from the `.md` button on the page
- Export many chats to one archive, with Shift-click to select a range
- Copy a chat to the clipboard as Markdown
- Save uploaded files, images and files written by Claude next to the text, or embed them in it
- Obsidian format with wikilinks and collapsible notes, or plain Markdown for Notion and other editors
- Optional thinking blocks and YAML frontmatter
- File name templates with `{date}`, `{time}`, `{title}` and `{model}`

An export is a ZIP archive:

```
rate-limiter-design.zip
├── 2026-07-04-rate-limiter-design.md
└── files/
    ├── diagram.png
    └── limiter.js
```

## Privacy

The extension has no server and no analytics. It reads conversations from claude.ai with your existing session and creates the files in the browser.

## Install

You need Node.js 20+.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the `dist` folder.

## How it works

Built with TypeScript, Preact, Vite and Manifest V3.

| Path | Purpose |
| --- | --- |
| `src/lib` | Reads conversations, creates Markdown and ZIP archives |
| `src/popup` | Toolbar popup |
| `src/content` | Button on the claude.ai page |
| `src/options` | Default settings |
| `src/background` | Opens the popup from the page button |

`npm test` checks the conversion: edited conversations, thinking blocks, attachments, duplicate names and special characters.

## Limitations

- Claude.ai has no public API for conversations. The extension uses the same internal requests as the website, so changes there can break it.
- Keep the popup open during a bulk export. Closing it stops the export.

This is an independent project. It is not affiliated with Anthropic.
