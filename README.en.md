# DSH SuperTools · Harness productivity toolkit

[简体中文](README.md) | **English**

A local **DeepSeek Harness** toolkit for conversation search, filename and content search, an independent editor, Git changes, sidebar enhancements, edge beams, and settings.

> **0.3.0 release**: install from GitHub Releases; npm availability is separate.

- [Detailed usage, installation, and migration](USAGE.md)
- [Safety, privacy, and limitations](SAFETY.md)
- Quick shortcut: macOS ⌘⇧K / Windows/Linux Ctrl⇧K; optional ⌘K takeover (turn it off to restore the native binding).
- [Changelog](CHANGELOG.md)

## Seven feature directions

Conversation, project, and editor stills use real plugin components with an isolated DSH mock host. sidebar-unread.png and sidebar-locate.png are native sidebar-marker captures from an isolated DSH Desktop rc.5 host with fictional sessions, not private conversations. See [settings-capture-evidence.json](demo/settings-capture-evidence.json) for that capture record. GIFs and the settings image use the current unmodified renderer in a fresh isolated browser with simulated host markup and fictional workspace/conversation/activity; no model calls were made. They are not native DSH screenshots or device-acceptance evidence. See [motion-capture-evidence.json](demo/motion-capture-evidence.json) for motion evidence.

### 1. Conversation search

Search Chinese fragments, English keywords, and literal punctuation; matching snippets show local timestamps. Open with ⌘⇧K / Ctrl⇧K; results verify sessionId + seq and attempt bounded native message-row positioning and highlighting. Empty query can show recent conversations or search history (up to 30 keywords).

![Conversation search](settings-examples/conversation.png)

### 2. Filename search

Narrow a project by filename and path before opening content search or the editor. The root is limited to the current attached session working directory.

![Project files](settings-examples/project-files.png)

### 3. File content search

Search saved UTF-8 files with literal, case, whole-word, regex, directory, file-mask, and changed-only filters. Unsaved buffers are excluded.

![Project content search](settings-examples/project-content.png)

### 4. Editor and Git

The independent editor previews complete files, protects unsaved edits, and shows saved-content changes against Git HEAD.

![Git editor](settings-examples/git-editor.png)

### 5. Sidebar enhancements

Manual unread is off by default and local. Locate expands the target project and ancestors and briefly highlights the row without switching conversations or clearing search.

![Manual unread](settings-examples/sidebar-unread.png)

![Sidebar Locate](settings-examples/sidebar-locate.png)

![Sidebar Locate motion capture (actual renderer, isolated mock host, fictional data)](settings-examples/sidebar-locate.gif)

### 6. Independent edge beams

Configure session-row and composer beams independently, follow structural task status, and respect reduced motion; child activity propagates to parent rows. The GIF is an actual-renderer demonstration under simulated status.

![Beam motion capture (actual renderer, isolated mock host, fictional data)](settings-examples/beam.gif)

### 7. Settings, appearance, and About

Choose frosted glass, host theme, or custom color/opacity/blur. Opening About contacts only the fixed public GitHub repository endpoint for its public star count: no session, chat, workspace, credentials, or referrer; no background polling; graceful offline behavior.

![Settings capture (actual renderer, isolated mock host, fictional data)](settings-examples/settings.png)

## Installation and compatibility

The real-host target is DSH Desktop 0.2.2-rc.5, with declared range >=0.2.2-rc.3 <0.2.3. Public 0.3.0 GitHub installation command:

```sh
dsh plugin --profile desktop add 'https://github.com/luorenyu/dsh-supertools.git#v0.3.0'
```

See [USAGE.md](USAGE.md) and [SAFETY.md](SAFETY.md).

## Development

Use Node.js 22+. Run locally:

```sh
npm test
npm run check
npm pack --ignore-scripts
```



[MIT License](LICENSE) · [Report an issue](https://github.com/luorenyu/dsh-supertools/issues)