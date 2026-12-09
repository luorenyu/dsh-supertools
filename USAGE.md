# DSH SuperTools usage, installation, and migration

This guide keeps operational detail out of the image-led README. It describes the 0.3.0 GitHub installation path.

## Compatibility

- Target real-host regression: DSH Desktop 0.2.2-rc.5.
- Declared host range: >=0.2.2-rc.3 <0.2.3.
- Node.js requirement for development: 22+.
- Install from GitHub Releases; npm availability is separate.

## Install the public 0.3.0 release

The public, documented GitHub tag is v0.3.0:

```sh
dsh plugin --profile desktop add 'https://github.com/luorenyu/dsh-supertools.git#v0.3.0'
```

A release tarball can be installed after downloading it from the repository Releases page:

```sh
dsh plugin --profile desktop add /path/to/renyuluo-dsh-supertools-0.3.0.tgz
```

Do not use an unscoped dsh-supertools package name. Do not claim npm availability for 0.3.0.

## Migrate from this project's old package

The old package identity is @renyuluo/dsh-deepsearch. This migration applies only to this project; it is not advice to remove another author's similarly named plugin.

1. Turn off optional native Cmd+K takeover in Settings.
2. Remove the old scoped package:

   ```sh
   dsh plugin --profile desktop remove @renyuluo/dsh-deepsearch
   ```

3. Install the public 0.3.0 GitHub tag or release tarball.
4. Re-enable Cmd+K only after confirming that DSH's original Session Search binding is recoverable.

Appearance and manual-unread preferences are local to the same host-page origin. They are not synced across devices. Keep the old package disabled while migrating so two copies do not load together.

## Conversation search

Open with macOS Cmd+Shift+K; the Windows/Linux Ctrl+Shift+K binding is documented but not physically regression-tested here. Choose All, Conversations, or Projects, then optionally select a workspace and Include archived.

- Chinese fragments, English text, and punctuation use literal substring matching.
- Results arrive while batches scan; no manual paging is required.
- A no-results state appears only after a complete scan.
- Read failures, timeouts, incomplete scans, and the 200-result cap are distinct notices.
- Changing the query or closing the panel cancels the old task.
- Empty-query mode can show recent conversations or local search history. History stores at most 30 deduplicated keywords after one second of idle input, never during IME composition; it does not store chat content or results.

A message result verifies sessionId + seq, then attempts bounded native-row positioning and text highlighting. A title result opens only the conversation. Native DOM changes, folded messages, Markdown transformations, and non-Chat views can make positioning unavailable without blocking the native conversation.

## Project files, editor, and Git

Project Content searches saved UTF-8 text in the current attached session's committed working directory. It does not authorize arbitrary client paths, workspace dropdown paths, unsaved buffers, symlinks, ignored files, dependency/build directories, or common secret configuration files. The host needs ripgrep (rg).

Use filename/path filters first, then literal, case-sensitive, whole-word, regex, directory, include/exclude glob, or changed-file filters. A single click previews the complete file within the UTF-8/512 KiB safety bound and jumps to the selected hit. Double-click or Enter opens the independent right-side editor.

The editor compares loaded or last-successfully-saved content, not Git HEAD, for its local edit markers. Git decorations are a separate saved-vs-HEAD view. Saving acknowledges a captured snapshot; edits made during saving remain dirty. External file changes are not silently overwritten. File tabs offer Save, Discard, or Cancel when closing.

## Sidebar enhancements and beams

Manual unread is opt-in. Right-click a conversation to mark unread/read; the marker uses the host's leading status seat and is local to this client. Native running, pending-interaction, and completion states take priority. Reading in DSH Mobile does not clear it because there is no public cross-device write API.

Locate Current Session expands the current conversation's project and ancestors and scrolls its list without switching conversations or clearing search. Unsupported, hidden, ambiguous, flat, or filtered host structures are reported or safely skipped.

Session-row and composer beams have independent switches and controls for style, speed, intensity, color, and reduced motion. They follow structural activity and fade after completion; a simulated host state in the motion GIF is demonstration data, not a real session.

## Settings and About

Settings groups are keyboard-accessible and use shared local preferences. Appearance offers frosted glass, host theme, or custom color, 55–100% opacity, and 0–32px blur. Reduced-transparency or unsupported blur falls back to an opaque panel.

Opening About may query only the fixed public GitHub repository endpoint for a public star count. It sends no session, chat, workspace, credentials, or referrer, uses a bounded request, never polls in the background, and shows an offline fallback. The star count is public repository metadata, not a product entitlement or user-specific measurement.

## Uninstall

Turn off Cmd+K takeover first. Then remove the installed package identity you actually installed, for example:

```sh
dsh plugin --profile desktop remove @renyuluo/dsh-supertools
```

If the host shortcut was changed externally, restore Session Search in DSH shortcut settings rather than assuming uninstall can rewrite it.

## Local verification

From the desktop package directory, use Node.js 22+:

```sh
npm test
npm run check
npm pack --ignore-scripts
```

These commands test and pack locally; they do not publish anything.
