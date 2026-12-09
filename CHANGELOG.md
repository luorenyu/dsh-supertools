# Changelog

## 0.3.0

- Add native SuperTools settings with shared preferences and searchable groups.
- Add independently configurable session-row and composer edge beams, with moving highlight, glow, and reduced-motion support. Match native corner geometry and follow the native task status through structural UI changes, with a brief fade on completion.
- Use accessible theme-aware settings switches and a 2–12 second animation period (0.5-second increments).
- Smoothly locate the current session in the sidebar, reveal collapsed workspaces, and highlight the target with a two-second theme-colored row glow and gradual fade without switching sessions.
- Display compact, high-density sidebar examples for unread marks and locating the current session.
- Keep session and composer beams active while associated subagents are running, even when the main agent is idle.
- Redesign the About page with branded header, Chinese version timeline, project information, GitHub support, public star count, version notes and feedback links.
- Refresh the bilingual README with current feature previews and separate detailed usage guides.

## 0.2.0

- Rename the product to DSH SuperTools and expand the public positioning from conversation search to a Harness productivity toolkit.
- Add compatibility validation for DeepSeek Harness 0.2.2-rc.5 while preserving stable internal routes and storage keys.
- Add project search, editor, Git decorations, inline HEAD diff, changed-file filtering and search-result pinning from the 0.1.18–0.1.21 development line.

## 0.1.21

- Show Git badges in file search and saved Git changes by line in previews and the editor. Navigate between changed blocks or open a read-only inline comparison against HEAD.
- Search only changed files alongside existing path filters. Return to the previous search position or pin its results in the editor for the current workspace.
- Add space below the Double Shift tab divider.

## 0.1.20

- Preview the selected project file without a second whole-project listing. Show an explicitly labeled search snippet when the full file cannot be read.
- Separate search notices from the results.

## 0.1.19

- Show workspace Git status and net line counts in project content search and the editor, with parent-directory markers in the file tree.
- Restore Double Shift when the sidebar terminal has focus.

## 0.1.17

- Add local search history: one-second idle recording outside IME composition, 30 deduplicated keywords, replay, individual deletion and clear; no result or chat content is stored.
- Add a persistent Default history preference with immediate tab ordering, preserved current content and the preferred start view on reopen.
- Open project results in the native new-conversation page without aborting host navigation; make one bounded sidebar expand/reveal attempt after navigation succeeds.
- Add opt-in macOS Desktop native ⌘K takeover through the official shortcut service, with recovery journaling, guarded rollback, original-binding restoration and unchanged ⌘⇧K fallback. Turn takeover off before uninstalling.
- Include archived conversations by default in the UI while retaining the backend API’s opt-in archive behavior; require confirmation before restoring archived results.
- Show recent conversations’ workspace and last update in local time, including live host summary fallback for older catalogs.
- Compact Settings: inline reset icon, concise shortcut help with full accessibility details, aligned Settings/Esc controls, and updated bilingual documentation and badges.
- Preserve existing appearance, manual-unread and local preference keys.

## 0.1.16

- Add public documentation images for the opt-in manual-unread settings, session context menu and left-side indicator, using fictional demo data.
- Reuse the native DSH `StateDot` unread component in the leading sidebar slot; native running, interaction and completion states retain priority.
- Stop result-list scrolling on mouse hover while preserving keyboard navigation and wraparound scrolling.
- Include the archive badges and confirmed restore-and-open workflow from the local 0.1.14–0.1.15 builds in the public release.
- Preserve existing local appearance and manual-unread preferences; manual unread remains off by default and local to each client.

## 0.1.15

- Preserve the concurrently added, opt-in local manual-unread menu, blue dot and settings alongside the archive-navigation fix.
- Keep the scoped package identity and local preference keys unchanged.

## 0.1.14

- Mark archived title and message hits with an explicit “已归档” badge.
- Confirm restoration before opening archived results in the native conversation.
- Recheck live workspace state and keep search results visible when restoration fails or is cancelled.
- Prevent duplicate restoration and stale navigation after closing or changing search scope.

## 0.1.13

- Publish the public npm package as `@renyuluo/dsh-deepsearch`; the unscoped package belongs to another author.
- Align the Cordis bundle package reference and browser module ID with the scoped identity.
- Preserve product title, repository, local appearance settings and search behavior.
- Document explicit replacement of this project’s prior unscoped GitHub install to avoid duplicate plugin instances.

## 0.1.12

First portable public GitHub release.

- Literal, case-insensitive Chinese and English conversation search.
- Current-session newest-first scanning and automatic bounded continuation.
- Highlighted compact previews and local minute-precision timestamps.
- Workspace/project filtering and optional archived sessions.
- Native conversation opening with exact-event checks and best-effort row navigation; no replacement transcript.
- Configurable glass, theme and custom appearance; wallpaper-plugin compatibility.
- Portable package-root bundle entry, localized metadata and manifest exports.
- No production dependencies, install scripts, external search endpoint or persistent conversation index.

Earlier versions were local development builds and are not part of this public repository history.
