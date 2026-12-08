# DSH SuperTools · Harness Productivity Toolkit

[![npm](https://img.shields.io/npm/v/%40renyuluo%2Fdsh-supertools?style=flat-square&color=3478f6)](https://www.npmjs.com/package/@renyuluo/dsh-supertools)
[![release](https://img.shields.io/github/v/release/luorenyu/dsh-supertools?style=flat-square&label=release&color=3478f6)](https://github.com/luorenyu/dsh-supertools/releases/latest)
[![CI](https://github.com/luorenyu/dsh-supertools/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/luorenyu/dsh-supertools/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-3478f6?style=flat-square)](LICENSE)
[![DeepSeek Harness plugin](https://img.shields.io/badge/DeepSeek_Harness-plugin-7652b7?style=flat-square)](https://github.com/luorenyu/dsh-supertools)

[简体中文](README.md) | **English**

A local productivity toolkit for **DeepSeek Harness** (formerly DeepSearch), including conversation and project search, an editor, and Git change browsing.

- **Search Chinese fragments**: literal substring matching without FTS tokenization, case-insensitive English matching, and literal punctuation.
- **Search message content**: conversation titles, user messages, and completed final assistant replies. Results show highlighted snippets and the message's local date and time.
- **Current conversation first**: search its newest messages first, then automatically scan the remaining conversations in batches.
- **Native conversation navigation**: open the original DSH conversation, load the exact message, and attempt to scroll to and highlight it—without replacing the conversation view.
- **Scope and appearance controls**: project/workspace filters, optional archived conversations, frosted glass, host theme, and custom color, opacity, and blur.
- **Optional manual unread**: enable session context-menu marking in settings, with the native leading unread dot, automatic clearing on re-entry, and local-only persistence.
- **Local search history**: record keywords after one idle second, keep up to 30, replay or delete them, and choose the default start tab without storing chat content.
- **Projects and shortcuts**: start native conversations from project results with a bounded sidebar reveal; optionally use macOS `⌘K` and restore the original binding when disabled.
- **No chat uploads**: reuse the host's authentication and history services with no additional production listener. Messages are never edited; archive state changes only after explicit restoration confirmation.

## Feature Preview

Except for the explicitly labeled sidebar illustration, these images use the **actual plugin components in an isolated mock host with fictional demo data**. They are not screenshots of your chats or the native DSH conversation page. Native message navigation must be verified in the real host; the demo does not simulate successful navigation. The screenshots show the Chinese UI; this English README does not change the plugin's interface language.

### Full-text search, highlighted snippets, and message timestamps

![Full-text search with Chinese matches and local message timestamps](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/01-search.png)

### Project and workspace filters

![Narrow the search to a project or workspace](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/02-projects.png)

### Archived conversations

![Optionally include archived conversations](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/03-archived.png)

### Three panel appearance modes

![Frosted-glass search panel](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/04-glass.png)

![Use the host theme](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/05-theme.png)

![Customize background color, opacity, and blur](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/06-custom.png)

### Optional extension: manual unread

Enable it in Settings, then mark a sidebar conversation unread/read from its context menu. Re-entering the conversation clears the mark. Preferences and marks remain local to this client. The settings image uses the actual plugin component. The context-menu image places a faithful fictional sidebar illustration inside the matching feature-card frame; it is not a native screenshot or runtime-verification evidence.

![Enable manual unread in Settings](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/07-unread-settings.png)

![Session context menu and leading unread indicator demonstration](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/08-unread-menu.png)

### Search history and compact settings

Keywords stay local, with a preferred start tab, replay and deletion. The CmdK demonstration uses an in-memory mock shortcut service, not real host configuration writes.

![Local history and preferred start tab](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/09-history.png)

![Compact settings and optional CmdK takeover](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/10-settings.png)

## Installation

The compatibility target is **DSH Desktop 0.2.2-rc.5**. Other versions and platforms have not completed real-desktop regression testing. The declared compatibility range is `>=0.2.2-rc.3 <0.2.3`; rc.5 is the target.

### Install from npm (once published)

The public package is [@renyuluo/dsh-supertools](https://www.npmjs.com/package/@renyuluo/dsh-supertools). The feature release documented here is **0.2.0**. Use the commands below; npm and GitHub Releases are the source of truth for publication status.

```sh
dsh plugin --profile desktop add @renyuluo/dsh-supertools
```

The public package name is **`@renyuluo/dsh-supertools`**. The former package was `@renyuluo/dsh-deepsearch`.

### Install from GitHub

```sh
dsh plugin --profile desktop add 'https://github.com/luorenyu/dsh-supertools.git#v0.2.0'
```

Alternatively, download the package from [Releases](https://github.com/luorenyu/dsh-supertools/releases), then install it:

```sh
dsh plugin --profile desktop add /path/to/renyuluo-dsh-supertools-0.2.0.tgz
```

> **Important: do not install using an unscoped npm package name.** Use `@renyuluo/dsh-supertools` or this repository's GitHub/Release URL instead.

When migrating from the previous scoped package, disable optional Cmd+K takeover first, remove the old package, then install the renamed package to avoid loading two copies:

```sh
dsh plugin --profile desktop remove @renyuluo/dsh-deepsearch
dsh plugin --profile desktop add @renyuluo/dsh-supertools
```

This migration applies only to this project's old installation; it is not a recommendation to remove another author's similarly named plugin. The appearance storage key is unchanged, so existing preferences are preserved on the same host page origin.

Component screenshots are from the prior 0.1.17 release; the approved fictional sidebar illustration is preserved. All demos use an isolated mock host and invented data, never private conversations. Native navigation and persisted shortcut integration require actual-host verification.

### Discover it in the DSH plugin marketplace

[Marketplace submission #15379](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/15379) was merged for the former DeepSearch listing; the renamed release requires a catalog update. [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) is the third-party community catalog used by `dshmarket`. Availability depends on the PR being merged and the marketplace being synchronized. **A GitHub release does not mean the plugin is already listed in the marketplace.**

Once accepted, search the relevant marketplace for **DSH SuperTools** or **会话全文搜索**. Check that the source is `luorenyu/dsh-supertools`, not another author's similarly named plugin. DSH also supports custom indexes, so catalog sources may differ between clients.

## Usage

| Action | Shortcut / control |
| --- | --- |
| Open or close search | macOS `⌘⇧K`; Windows/Linux `Ctrl⇧K` (not tested on physical devices) |
| Select a result | `↑` / `↓` |
| Open a result | `Enter`; clicking a project result or pressing Enter starts a native conversation in that workspace |
| Close the panel | `Esc` or click outside |
| Set the search scope | All / Conversations / Projects, workspace dropdown, include archived |
| Adjust the panel and extensions | “设置” (Settings) in the upper-right corner |

By default, DSH SuperTools leaves DSH's native `⌘K` alone; takeover is optional in Settings. It does not claim `⌘F`, commonly used by other search plugins.

Include archived is checked by default and can be unchecked. With an empty query, recent conversations show the project and session's last update in local time (`YYYY/MM/DD HH:mm`); missing metadata displays 未分配项目 / 时间未知. The reset-arrow icon after the blur slider restores default appearance and exposes a hover tooltip.

With an empty query, switch between Recent conversations and Search history. The Default history checkbox, before Include archived, remembers a local preference: checked puts Search history first; unchecked puts Recent conversations first. Changing it reorders tabs without switching the current content; reopening selects the first tab. Keywords are saved after one second of idle input, never during IME composition; at most 30 exact-deduplicated keywords are kept, newest first. Clicking a history entry or selecting it with Enter searches again without directly opening a conversation. Individual deletion and Clear history affect only local keywords, not results or chat messages.

Enter a Chinese fragment or an English keyword. Search continues automatically, with results appearing as each batch is scanned—no manual paging is required. “No results” is shown only after a complete scan finds no matches. Read failures, timeouts, incomplete scans, and the 200-result limit are reported separately. Changing the query or closing the panel cancels the previous task.

Opening a message result takes you to the native conversation. The plugin verifies the exact message using `sessionId + seq`, then attempts to locate and highlight the corresponding native row. The status area lets you return to search or clear the highlight. Switching conversations or feature pages releases navigation resources. Title results only open the conversation; they do not claim successful message positioning.

Project results open the native new-conversation page first, then make one bounded attempt to expand the target workspace and folded ancestors and reveal the workspace and conversation in the sidebar. Manual scrolling, further input, or another result stops the attempt. A collapsed sidebar, flat/filtered view, or changed host DOM may skip sidebar reveal without preventing navigation. The workspace dropdown still only filters search scope.

### Project content search and editor

Open Project content from DSH SuperTools. The backend resolves the current attached session's committed working directory; a client path or workspace dropdown never authorizes a root. Only saved UTF-8 text is searched. Ignore rules, dependency/build folders and common secret configuration files are excluded; symlinks are not traversed. The host requires ripgrep (rg).

Literal, case-sensitive, whole-word and regex searches with project-relative directory and include/exclude globs produce file-grouped high-contrast snippets. File headers, hover and selection use distinct surfaces; hovering never changes selection. Opening a hit revalidates the project/file boundary and targets the independent DSH SuperTools native right-side code editor. Refresh search after saving; unsaved buffers are not searched.

The local correction uses a native Project content conversation tab instead of a bottom workbench. A blank-session compatibility entry preserves the existing draft. The canonical project path appears before searching; advanced filters start collapsed. File-grouped results support keyboard selection and Enter, and remain intact while a file opens on the right. Complete zero-result and incomplete-scan states are distinct; budget limits and skipped files are disclosed rather than presented as a whole-project zero match.

The new editor has its own native kind and no Better Sidebar runtime dependency or interception of its file types. Changes compare loaded/latest successfully saved contents, not Git HEAD: green additions, blue modifications and expandable gray deleted-text anchors, with symbols as well as color. Saving acknowledges the captured snapshot only; newer edits remain dirty. External changes are not silently overwritten. Owned file tabs offer save/discard/cancel closing; the host outer close/application exit only flushes bounded local recovery drafts, with no global quit-veto guarantee. The earlier local Better Sidebar patch remains separate and is not required. These features are included in 0.2.0; real-host acceptance and measured performance are recorded separately.

Project search uses a transparent body and inherits conversation typography; only keyword highlights receive explicit readable colors. A session/project transition clears old search, returns to Conversation, and collapses only an owned DSH SuperTools editor. Unsaved files and undo history remain isolated by session plus canonical root, without auto-saving or discarding. The outer native title is fixed to DSH SuperTools编辑器.

Desktop `⌘⇧F` (`Ctrl⇧F` on Windows/Linux, not device-tested) opens project content search; Web declares no default for this command, preserving host bindings while keeping the button entry; double Shift opens project Files / Text search. Both reuse DSH SuperTools appearance, not IDE semantic Classes / Symbols / Actions. Shortcut conflicts never override another binding. Double Shift requires two complete unmodified press/release cycles and works with the sidebar terminal focused without intercepting its input. IME composition and embedded pages remain excluded.

Double Shift (Files and Text), Find in Files, and the editor show saved changes against Git HEAD in the current workspace. The file tree also marks changed directories. Preview and editor line markers preserve source line numbers; the editor can navigate hunks or show a read-only comparison. Unsaved edits hide Git line markers. The changed-files filter works with directory and file masks and searches the whole eligible file. Use the editor toolbar to return to your last search, or pin one workspace-bound result snapshot in the right pane.

All three search dialogs share theme/custom color, opacity and blur preferences. Edge/corner resizing is symmetric about the Harness window center; each dialog remembers its dimensions and offers reset. Project result/preview separators support vertical dragging and arrow keys with independent remembered ratios. Single click previews the complete read-only file, not a seven-line snippet, jumps to the selected hit and preserves vertical/horizontal scrolling. Other hits in that file reuse the current read; closing or changing criteria reloads. Double click or Enter opens the editor. Filename/path matches are safely highlighted as text. Preview retains UTF-8/512 KiB safety limits and explicitly reports inability to load the complete file rather than silently truncating. The content header provides clear, case, word and regex controls, real project/directory/custom scopes and optional comma-separated file masks (such as `*.kt, *.java`), with excludes in advanced filters and no pretend IDE Module semantics.

### Optional native ⌘K takeover

Enable “使用 ⌘K 打开 DSH SuperTools” in Settings to replace native session search with DSH SuperTools through the official DSH shortcut service on macOS Desktop. ⌘⇧K remains available. Off by default; disabling restores the original override, including custom bindings. This writes DSH shortcut preferences and saves a local recovery journal, surviving reload.

**Turn takeover off before uninstalling.** Direct removal cannot automatically restore host preferences; use DSH shortcut settings to restore Session Search and clear the DSH SuperTools binding. Failed writes attempt a safe rollback; externally changed bindings are not overwritten and recovery data is kept. Currently macOS Desktop only, not an arbitrary shortcut recorder.

### Opening archived results

With “含归档” (Include archived) enabled, archived title and message hits display an **“已归档”** badge. Selecting one keeps the results visible and asks for confirmation. Only **“恢复并打开” (Restore and open)** calls the host unarchive command, then opens the native conversation and attempts message positioning. Cancel does not change archive state.

Failures or timeouts keep results visible with an error. DSH SuperTools does not silently navigate or automatically rearchive. An issued restoration request cannot necessarily be withdrawn: closing the panel or changing the query cancels subsequent navigation, but the host may still finish the explicitly confirmed restoration.

## Appearance

- **Frosted glass**: prefer the host input field's glass background and blur only the area behind the search panel.
- **Follow DSH**: use an opaque background from the host theme.
- **Custom**: choose a color, opacity from 55–100%, and blur from 0–32px, or restore the defaults.

DSH SuperTools does not dim the screen or blur the entire DSH page. Its compatibility fix for wallpaper plugins' opaque-dialog rules applies only to its own panel. Preferences are saved locally in `localStorage`; if storage is blocked, settings remain usable for the current session. An opaque fallback is used when reduced transparency is requested or backdrop blur is unsupported.

## Sidebar locate and native-style icons

“定位当前会话” appears immediately before the workspace search button. It expands the current main conversation’s project and ancestors and scrolls only its list, without navigating, clearing search/filter conditions, or collapsing other projects. Hidden or ambiguous targets and unsupported host markup are reported or safely skipped. This is a narrowly scoped current-host DOM adapter, not a stable public reveal API.

Editor Find, Save and file-tree controls reuse native host icons; Undo/Redo use explicitly custom SVGs with matching size and stroke. The manual unread menu uses envelope SVGs with unchanged local-only behavior. Reading in DSH Mobile does not clear these markers: the current host exposes no public manual-unread write API, and this change does not implement cross-device synchronization.

## Optional extension: manual unread markers

Enable “会话未读标记” in Settings (off by default). Right-click a sidebar conversation to mark it unread/read; the marker reuses DSH’s native unread `StateDot` component to the left of the title, with host-owned colors and dimensions. Entering a conversation clears its manual marker. Marking the already-open conversation does not immediately clear it.

Preferences and markers stay in this client’s local storage, do not sync across devices and do not change native completion notifications. Disabling the extension hides menus and dots but keeps markers. Markers share the native leading status seat; running, pending-interaction and native completion states take priority. Archived and blank conversations do not show manual dots. Storage failures are reported in Settings; changes remain usable for the current session.

## Privacy and Limitations

- Reads history through the host's public services, not by parsing private chat files directly. It does not upload chats or write to original messages. The search API uses the host's owner-authenticated `connection.fetch` routes.
- By default, searches regular conversation titles, user messages, and completed final assistant replies. Tool output, reasoning, subagents, and unfinished replies are excluded. The UI includes archived conversations by default and lets you opt out; the underlying API still requires an explicit archive flag.
- Uses bounded memory, short-lived cursors, and batch scanning—**not a persistent incremental index**. Initial searches through very long histories may be slower. At most 200 results are displayed. Cursors expire after two minutes of inactivity, requiring a new search.
- Each conversation's history snapshot at its first read defines the scope of that scan. Messages appended during scanning appear only after a new search. History revisions or truncation explicitly require restarting the search.
- Project results in conversation search come from registered workspaces. The separate Project content feature searches saved text in the current attached session; it does not execute commands.
- Message timestamps use the local time zone and the format `YYYY/MM/DD HH:mm`. Missing or invalid timestamps are not invented.
- Exact positioning uses a DOM compatibility adapter for the current host, not a stable public scrolling API. Folded messages, Markdown transformations, non-Chat views, host upgrades, or native scrolling policies may prevent positioning or exact-text highlighting. The plugin reports these states without blocking the native conversation.

## Development and Testing

Conversation search uses plain JavaScript. The independent editor uses bundled CodeMirror; editor source changes require rebuilding and preserving the third-party license inventory. Use Node.js 22+:

```sh
git clone https://github.com/luorenyu/dsh-supertools.git
cd dsh-supertools
npm test
npm run check
npm pack --ignore-scripts
```

Core tests cover literal matching, Chinese and Unicode ranges, history projection, reverse pagination, automatic continuation, cancellation/timeouts/cursors, native navigation lifecycle, snippet rendering, timestamps, and appearance. Component screenshots and mock-service tests are not equivalent to real-host acceptance testing across every host version, theme, and platform.

Code overview:

- [client.js](client.js): search panel, shortcuts, snippets, appearance, and native navigation adapter.
- [host.js](host.js): authenticated routes and request limits.
- [search-core.js](search-core.js): conversation catalog, final-reply projection, substring matching, and pagination.
- [tests](tests): host-independent unit and contract regression tests.

Uninstall:

```sh
dsh plugin --profile desktop remove @renyuluo/dsh-supertools
```

[MIT License](LICENSE) · [Report an issue](https://github.com/luorenyu/dsh-supertools/issues)
