import {execFile} from 'node:child_process';
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute, join, relative} from 'node:path';
import {promisify} from 'node:util';
import {inside, protectedFile, relativeFile} from './project-search.js';
import {EDITOR_MAX_FILE_BYTES} from './project-files.js';
import {SearchError} from './search-core.js?deepsearch=0.2.0';

const execute = promisify(execFile);
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const statuses = {A: 'added', D: 'deleted', M: 'modified', T: 'typechanged', U: 'conflicted'};
const emptyTrees = new Map([
  ['sha1', '4b825dc642cb6eb9a060e54bf8d69288fbee4904'],
  ['sha256', '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321'],
]);
const env = {
  PATH: '/usr/bin:/bin', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1',
  GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_NO_REPLACE_OBJECTS: '1',
};

const unavailable = () => new SearchError('Git changes are unavailable for this project', 503, 'GIT_UNAVAILABLE');
const unsupported = () => new SearchError('This file does not support a text Git diff', 422, 'GIT_DIFF_UNSUPPORTED');
const diffLimit = () => new SearchError('Git diff exceeds the preview limit', 413, 'GIT_DIFF_LIMIT');
const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

function parseHunks(output) {
  const hunks = [];
  let current, changedLines = 0;
  const verify = () => {
    if (current && (current.oldCount !== current.removed.length || current.newCount !== current.added.length)) throw unavailable();
  };
  for (const line of decoder.decode(output).split('\n')) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/u.exec(line);
    if (header) {
      verify();
      if (hunks.length >= 500) throw diffLimit();
      const [, oldStart, oldCount = '1', newStart, newCount = '1'] = header;
      current = {oldStart: +oldStart, oldCount: +oldCount, newStart: +newStart, newCount: +newCount, removed: [], added: []};
      changedLines += current.oldCount + current.newCount;
      if (changedLines > 10000) throw diffLimit();
      hunks.push(current);
    } else if (current && (line.startsWith('-') || line.startsWith('+'))) {
      current[line[0] === '-' ? 'removed' : 'added'].push(line.slice(1).replace(/\r$/u, ''));
    }
  }
  verify();
  return hunks;
}

function *records(bytes) {
  for (let at = 0, end; (end = bytes.indexOf(0, at)) !== -1; at = end + 1) yield bytes.subarray(at, end);
}
function displayPath(bytes) {
  try {
    const name = relativeFile(decoder.decode(bytes));
    if (!protectedFile(name)) return name;
  } catch { /* Unrepresentable or unsupported by project search/editor. */ }
}
function parseTracked(output, files, maxFiles) {
  const entries = records(output);
  let current = entries.next();
  const sameMode = new Set(), withStats = new Set();
  // Git emits raw header/path pairs first, then numstat records from the same comparison.
  while (!current.done && current.value[0] === 58) {
    const [oldMode, newMode, , , code] = current.value.toString('ascii', 1).split(' ');
    const status = statuses[code];
    const next = entries.next();
    if (next.done) return;
    const path = displayPath(next.value);
    if (status && path && (files.has(path) || files.size < maxFiles)) {
      if (files.get(path)?.status !== 'conflicted') files.set(path, {path, status, additions: null, deletions: null});
      if (status === 'modified' && oldMode === newMode) sameMode.add(path);
    }
    current = entries.next();
  }
  for (; !current.done; current = entries.next()) {
    const record = current.value;
    const first = record.indexOf(9), second = record.indexOf(9, first + 1);
    if (first < 0 || second < 0) continue;
    const file = files.get(displayPath(record.subarray(second + 1)));
    if (!file || file.status === 'conflicted') continue;
    withStats.add(file.path);
    const added = record.toString('ascii', 0, first), removed = record.toString('ascii', first + 1, second);
    if (/^\d+$/u.test(added) && /^\d+$/u.test(removed) && Number.isSafeInteger(+added) && Number.isSafeInteger(+removed)) {
      file.additions = +added; file.deletions = +removed;
    }
  }
  // Git can emit raw M for a dirty stat entry even when the working bytes equal HEAD.
  // The same comparison omits numstat in that case; binary changes still emit '-'.
  for (const path of sameMode) if (!withStats.has(path) && files.get(path)?.status === 'modified') files.delete(path);
}

/** One bounded read-only command batch per authorized project, shared while in flight. */
export function createProjectGit({gitPath = '/usr/bin/git', exec = execute, timeoutMs = 3500,
  maxOutputBytes = 2 * 1024 * 1024, maxFiles = 5000, maxConcurrent = 2} = {}) {
  if (!isAbsolute(gitPath)) throw new TypeError('Git executable must be an absolute host path');
  const active = new Map(), diffs = new Set();
  let disposed = false;

  function runner(root, signal) {
    const base = ['--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null',
      '-c', 'core.attributesFile=/dev/null', '-c', 'core.bigFileThreshold=4m', '-c', 'core.preloadIndex=false',
      '-c', 'diff.autoRefreshIndex=false'];
    return async (args, overrides = [], cwd = root) => {
      signal.throwIfAborted();
      const {stdout} = await exec(gitPath, [...base, ...overrides, ...args], {cwd, env: cwd === root ? env : {...env, GIT_CEILING_DIRECTORIES: tmpdir()}, signal, shell: false,
        encoding: 'buffer', maxBuffer: maxOutputBytes, killSignal: 'SIGKILL', windowsHide: true});
      signal.throwIfAborted();
      return stdout;
    };
  }

  async function repository(root, run) {
    const repo = decoder.decode(await run(['rev-parse', '--is-inside-work-tree', '--show-object-format', '--show-toplevel']));
    const [, objectFormat, repoRoot] = /^true\n(sha1|sha256)\n(.+)\n$/u.exec(repo) ?? [];
    if (!repoRoot || !isAbsolute(repoRoot)) throw unavailable();
    // Worktree configuration must not redirect the scoped read to an unrelated checkout.
    const topLevel = await realpath(repoRoot);
    if (topLevel !== root && !inside(topLevel, root)) throw unavailable();
    let head;
    try {head = (await run(['rev-parse', '--verify', '-q', 'HEAD^{tree}'])).toString('ascii').trim();}
    catch (error) {
      if (error.code !== 1) throw error;
      head = emptyTrees.get(objectFormat);
    }
    if (!objectId.test(head)) throw unavailable();
    return {topLevel, head, objectFormat};
  }

  async function collect(root, signal) {
    const run = runner(root, signal);
    const {head} = await repository(root, run);
    // Git's in-process diff can apply Git clean filters to the saved working tree.
    // Disable configured filter commands, not just external diff and textconv.
    let filterConfig;
    try {filterConfig = await run(['config', '--null', '--name-only', '--get-regexp', '^filter\..*\.(clean|process|required)$']);}
    catch (error) {if (error.code !== 1) throw error;}
    const overrides = [];
    if (filterConfig) for (const record of records(filterConfig)) {
      const key = decoder.decode(record);
      if (overrides.length >= 128 || !/^filter\.[\w./ -]+\.(?:clean|process|required)$/u.test(key)) throw unavailable();
      overrides.push('-c', key + (key.endsWith('.required') ? '=false' : '='));
    }
    const files = new Map();
    parseTracked(await run(['diff', '--raw', '--numstat', '-z', '--relative', '--no-renames', '--no-ext-diff',
      '--no-textconv', '--ignore-submodules=all', '-O/dev/null', head, '--', '.'], overrides), files, maxFiles);
    let complete = files.size < maxFiles;
    // Keep tracked decorations if untracked discovery alone exceeds its budget.
    if (complete) try {
      for (const item of records(await run(['ls-files', '--others', '--exclude-standard', '-z', '--', '.']))) {
        const path = displayPath(item);
        if (path && !files.has(path)) files.set(path, {path, status: 'untracked', additions: null, deletions: null});
        if (files.size >= maxFiles) {complete = false; break;}
      }
    } catch {complete = false;}
    signal.throwIfAborted();
    return {complete, files: [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)};
  }

  async function readSnapshot(root, signal) {
      signal?.throwIfAborted();
      if (disposed) return null;
      let batch = active.get(root);
      if (!batch) {
        if (active.size >= maxConcurrent) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        batch = {controller, users: 0, result: collect(root, controller.signal).catch(() => null).finally(() => {
          clearTimeout(timer); active.delete(root);
        })};
        active.set(root, batch);
      }
      batch.users++;
      let onAbort;
      try {
        if (!signal) return await batch.result;
        return await new Promise((resolve, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener('abort', onAbort, {once: true});
          batch.result.then(resolve, reject);
        });
      } finally {
        signal?.removeEventListener('abort', onAbort);
        if (!--batch.users) batch.controller.abort();
      }
  }

  async function compare(root, path, text, signal) {
    const run = runner(root, signal);
    const {head, topLevel, objectFormat} = await repository(root, run);
    const repoPath = relative(topLevel, join(root, path));
    const literal = ':(top,literal)' + repoPath;
    const [attr, unmerged] = await Promise.all([
      run(['check-attr', '-z', 'diff', '--', path]),
      run(['ls-files', '--unmerged', '-z', '--', literal]),
    ]);
    if (unmerged.length || decoder.decode(attr).split('\0')[2] === 'unset') throw unsupported();
    let previous = Buffer.alloc(0);
    if (head !== emptyTrees.get(objectFormat)) {
      const entry = await run(['ls-tree', '--full-tree', '-z', head, '--', literal]);
      if (entry.length) {
        const [record, ...extra] = [...records(entry)];
        const [, object, name] = /^100(?:644|755) blob ([0-9a-f]+)\t(.*)$/u.exec(decoder.decode(record)) ?? [];
        if (extra.length || !objectId.test(object ?? '') || name !== repoPath) throw unsupported();
        const size = Number((await run(['cat-file', '-s', object])).toString('ascii').trim());
        if (!Number.isSafeInteger(size) || size < 0) throw unavailable();
        if (size > EDITOR_MAX_FILE_BYTES) throw diffLimit();
        previous = await run(['cat-file', 'blob', object]);
        if (previous.length !== size || previous.includes(0)) throw unsupported();
      }
    }
    let oldText;
    try {oldText = decoder.decode(previous);} catch {throw unsupported();}
    // The editor treats bare CR as a line boundary; Git's line coordinates do not.
    if (/\r(?!\n)/u.test(oldText) || /\r(?!\n)/u.test(text)) throw unsupported();
    if (oldText === text) return [];
    // Git never reopens the actual worktree file: compare the exact bytes behind
    // the editor revision against the one regular HEAD blob, outside repo config.
    const sandbox = await mkdtemp(join(tmpdir(), 'deepsearch-diff-'));
    try {
      await writeFile(join(sandbox, 'before'), previous, {mode: 0o600, signal});
      await writeFile(join(sandbox, 'after'), text, {mode: 0o600, signal});
      const args = ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--text',
        '--unified=0', '--inter-hunk-context=0', '--', 'before', 'after'];
      let output;
      try {output = await run(args, [], sandbox);}
      catch (error) {if (error.code !== 1) throw error; output = error.stdout;}
      signal.throwIfAborted();
      const hunks = parseHunks(output);
      if (!hunks.length) throw unavailable();
      return hunks;
    } finally {await rm(sandbox, {recursive: true, force: true});}
  }

  return {
    async snapshot(root, signal) {
      return (await readSnapshot(root, signal))?.files ?? [];
    },
    async completeSnapshot(root, signal) {
      const result = await readSnapshot(root, signal);
      if (!result?.complete) throw unavailable();
      return result.files;
    },
    async diff(root, path, read, signal) {
      signal?.throwIfAborted();
      if (disposed || diffs.size >= maxConcurrent) throw unavailable();
      const controller = new AbortController();
      const abort = () => controller.abort(signal.reason);
      signal?.addEventListener('abort', abort, {once: true}); diffs.add(controller);
      const timer = setTimeout(() => controller.abort(unavailable()), timeoutMs);
      try {
        const text = await read(controller.signal);
        controller.signal.throwIfAborted();
        const hunks = await compare(root, path, text, controller.signal);
        // Revalidate both authorization and version before returning the patch.
        await read(controller.signal);
        controller.signal.throwIfAborted();
        return hunks;
      } catch (error) {
        signal?.throwIfAborted();
        controller.signal.throwIfAborted();
        if (error instanceof SearchError) throw error;
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw diffLimit();
        throw unavailable();
      } finally {
        clearTimeout(timer); diffs.delete(controller); signal?.removeEventListener('abort', abort);
      }
    },
    dispose() {
      disposed = true;
      for (const batch of active.values()) batch.controller.abort();
      for (const controller of diffs) controller.abort();
    },
  };
}
