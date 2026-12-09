# DSH SuperTools safety, privacy, and limitations

## Data boundary

DSH SuperTools is a local plugin. Conversation search reads through the host's public history service and owner-authenticated connection.fetch route. It does not parse private chat files, upload chats, write original messages, or open an extra production listener.

The default projection includes conversation titles, user messages, and completed final assistant replies. Tool output, reasoning, subagent content, unfinished replies, and project file contents are excluded from conversation search. Project Content is separate: it searches only saved UTF-8 text in the attached session's committed working directory and never executes commands.

Settings, manual-unread marks, search history, appearance choices, shortcut recovery data, and bounded recovery drafts are local to the client. They are not cross-device synchronized. Search history stores keywords only, up to 30 entries; it does not store chat messages or result bodies.

## About network behavior

The About view can contact one fixed public GitHub repository endpoint to read public star count metadata. This request is made only when About is visible, has a bounded lifetime, does not poll in the background, omits credentials and referrer, and includes no session, conversation, workspace, file, or user content. Offline or failed requests show a graceful unknown/offline state. Opening About is therefore distinct from searching conversations or sending telemetry.

## Confirmation and destructive actions

- Restoring an archived result requires an explicit Restore and open confirmation. Cancel leaves archive state unchanged.
- Closing an editor with unsaved changes offers Save, Discard, or Cancel. External file changes are not silently overwritten.
- Cmd+K takeover is opt-in. Turn it off before uninstalling; direct removal cannot guarantee host shortcut restoration.
- Unread markers are local UI metadata and do not alter native completion notifications or message state.
- A confirmed archive restoration request may finish at the host even if the panel later closes; changing a query cancels only subsequent navigation.

## Search and resource limits

Search uses bounded memory, short-lived cursors, and batch scanning rather than a persistent incremental index. Cursors expire after two minutes idle. At most 200 results are displayed. Each conversation's first-read history snapshot defines that scan; newly appended messages require a new search. History revision or truncation requires restarting.

Project Content excludes unsaved buffers and applies safe UTF-8/512 KiB preview limits. A skipped file, budget limit, or incomplete scan is reported separately from a complete zero-result search. Symlinks, ignored files, dependency/build directories, and common secret files are not traversed by default.

## Host compatibility limits

Declared host range is >=0.2.2-rc.3 <0.2.3, with DSH Desktop 0.2.2-rc.5 as the real-host target. Other versions/platforms are not implied verified. Native message and sidebar positioning use current-host DOM compatibility adapters, not stable public scrolling/reveal APIs. Folded messages, Markdown transformations, non-Chat views, sidebar filters, host upgrades, reduced transparency, or native scrolling policy can prevent exact positioning. The plugin reports that state and leaves the native host usable.

The Windows/Linux shortcut is documented but not physically regression-tested. DSH Mobile has no public manual-unread write API; markers therefore do not synchronize or clear from mobile reading.

## Demo and screenshot provenance

The conversation, project, and editor stills are shipped UI component captures using fictional data in an isolated/mock host. sidebar-unread.png and sidebar-locate.png are native sidebar-marker captures from an isolated DSH Desktop rc.5 host with fictional sessions; their record is [settings-capture-evidence.json](demo/settings-capture-evidence.json). sidebar-locate.gif, beam.gif, and settings.png use the current unmodified renderer in a fresh isolated browser with simulated host markup and fictional workspace/conversation/activity. No model calls were made. They are visual demonstrations, not evidence of private conversations or every real-host state. Motion evidence is [motion-capture-evidence.json](demo/motion-capture-evidence.json).

## Publication status

The public installation command in the usage guide points to the 0.3.0 GitHub tag. npm availability is separate.

## Reporting

When reporting a problem, include host version, platform, whether the setting is enabled, exact scope, whether the scan completed, and the visible notice. Do not attach private chat content or workspace files unless you have independently redacted them.
