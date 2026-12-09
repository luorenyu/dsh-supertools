import {spawn as spawnProcess} from 'node:child_process';
import {constants} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';
import {createHash, randomUUID} from 'node:crypto';
import {SearchError} from './search-core.js?deepsearch=0.3.0';

export const PROJECT_SEARCH_LIMITS = Object.freeze({queryLength: 256, maxConcurrent: 2, timeoutMs: 15000,
  maxResultFiles: 100, maxMatches: 1000, maxFileBytes: 524288, maxBatchFiles: 128, maxBatchBytes: 2097152,
  readConcurrency: 8, scanTimeoutMs: 12000, maxTotalBytes: 268435456, maxOutputBytes: 16777216,
  maxDiscoveryBytes: 2097152, snippetLength: 1024, maxCacheBytes: 16777216, maxCacheEntries: 1024,
  directoryPageSize: 100, maxDirectoryEntries: 10000, maxDirectoryCursors: 128, directoryCursorTtlMs: 300000});
export const PROJECT_SEARCH_OMIT = Object.freeze(['.git', 'node_modules', 'build', 'dist', '.env', '.env.*', '*credentials*', '.aws', '.ssh',
  '.npmrc', '.netrc', '*.pem', '*.key', 'id_rsa*', 'id_ed25519*', '*secrets*', '.deepsearch-editor-*.tmp']);
const OMIT = PROJECT_SEARCH_OMIT;
const fail = (message, status = 400, code = 'INVALID_REQUEST') => new SearchError(message, status, code);
const aborted = () => new DOMException('Project search aborted', 'AbortError');
const decoder = new TextDecoder('utf-8', {fatal: true});
export const inside = (root, file) => {const rel = path.relative(root, file); return rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);};
function object(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw fail('Invalid project search fields');
  if (typeof input.sessionId !== 'string' || !input.sessionId.trim() || input.sessionId.length > 512 || /[\x00-\x1f]/u.test(input.sessionId)) throw fail('Invalid sessionId');
}
function filters(value, name) {
  if (value === undefined || value === '') return [];
  const list = typeof value === 'string' ? value.split(',').map(item => item.trim()) : value;
  if (!Array.isArray(list) || list.length > 20 || list.some(item => typeof item !== 'string' || !item || item.length > 256 ||
    /[\x00-\x1f\x7f\\{}]/u.test(item) || /^[!\-/]/u.test(item) || /^[a-z]:/iu.test(item) || item.split('/').includes('..'))) throw fail('Invalid ' + name + ': use at most 20 relative globs without traversal, negation, braces or backslashes');
  return list;
}
export function relativeFile(value) {
  if (typeof value !== 'string' || !value || value.length > 4096 || /[\x00-\x1f\x7f\\]/u.test(value) || path.isAbsolute(value) || /^[a-z]:/iu.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) throw fail('path must be a relative project result path');
  return value;
}
export function protectedFile(value) {
  return value.split('/').some(part => /^\.deepsearch-editor-.*\.tmp$/u.test(part) || /^(?:\.git|node_modules|build|dist|\.env(?:\..*)?|\.aws|\.ssh|\.npmrc|\.netrc|id_rsa.*|id_ed25519.*)$/iu.test(part) || /credentials|secrets|\.(?:pem|key)$/iu.test(part));
}
function literalGlob(value) {
  return value.replace(/[\[\]*?{} ]/gu, character => '[' + character + ']');
}
function directoryFilter(value) {
  if (value === undefined || value === '' || value === '.') return '';
  return relativeFile(typeof value === 'string' ? value.replace(/\/$/u, '') : value);
}
function expectedRoot(input, required = false) {
  if ((required || input.root !== undefined) && (typeof input.root !== 'string' || !path.isAbsolute(input.root) || /[\x00-\x1f]/u.test(input.root))) throw fail('root expectation must be an absolute path');
}
function snippet(text, ranges, limit) {
  let left = Math.max(0, (ranges[0]?.[0] ?? 0) - Math.floor(limit / 4));
  if (left && /[\uDC00-\uDFFF]/u.test(text[left])) left--;
  let right = Math.min(text.length, left + limit - 2);
  if (right < text.length && /[\uDC00-\uDFFF]/u.test(text[right])) right--;
  const prefix = left ? '…' : '';
  return {text: prefix + text.slice(left, right) + (right < text.length ? '…' : ''), ranges: ranges.filter(([start, end]) => start >= left && end <= right).map(([start, end]) => [start - left + prefix.length, end - left + prefix.length])};
}

/** Host dependencies only; request input never selects roots or executables. */
export function createProjectSearch({resolveRoot, readGit, spawn = spawnProcess, rgPaths, limits: overrides = {}} = {}) {
  if (typeof resolveRoot !== 'function') throw new TypeError('resolveRoot is required');
  const limits = {...PROJECT_SEARCH_LIMITS};
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in limits) || !Number.isSafeInteger(value) || value <= 0 || value > limits[key]) throw new TypeError('Invalid project search limit: ' + key);
    limits[key] = value;
  }
  if (limits.snippetLength < 8) throw new TypeError('snippetLength must be at least 8');
  if (rgPaths !== undefined && (!Array.isArray(rgPaths) || !rgPaths.length || rgPaths.some(item => typeof item !== 'string' || !path.isAbsolute(item)))) throw new TypeError('rgPaths must be absolute host executable paths');
  const active = new Set(), controls = new Set(), searchedRoots = new Map(), snapshotIndex = new Map(), directoryCursors = new Map();
  let cacheBytes = 0;
  function remember(key, records, bytes) {
    if (disposed || bytes > limits.maxCacheBytes) return;
    if (snapshotIndex.has(key)) {cacheBytes -= snapshotIndex.get(key).bytes; snapshotIndex.delete(key);}
    snapshotIndex.set(key, {records, bytes}); cacheBytes += bytes;
    while (snapshotIndex.size > limits.maxCacheEntries || cacheBytes > limits.maxCacheBytes) {
      const oldest = snapshotIndex.keys().next().value; cacheBytes -= snapshotIndex.get(oldest).bytes; snapshotIndex.delete(oldest);
    }
  }
  let disposed = false;
  async function operation(signal, action, control = false) {
    if (disposed) throw fail('Project search is disposed', 503, 'DISPOSED');
    signal?.throwIfAborted();
    const admissions = control ? controls : active;
    if (admissions.size >= (control ? 32 : limits.maxConcurrent)) throw fail(control ? 'Too many project root checks' : 'Too many project searches', 429, 'BUSY');
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason ?? aborted());
    signal?.addEventListener('abort', abort, {once: true}); admissions.add(controller);
    const timer = setTimeout(() => controller.abort(fail('Project search timed out', 408, 'TIMEOUT')), limits.timeoutMs);
    try {
      return await new Promise((resolve, reject) => {
        const stop = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', stop, {once: true});
        Promise.resolve().then(() => {controller.signal.throwIfAborted(); return action(controller.signal);}).then(resolve, reject).finally(() => controller.signal.removeEventListener('abort', stop));
      });
    } finally {clearTimeout(timer); signal?.removeEventListener('abort', abort); admissions.delete(controller);}
  }
  async function rootFor(sessionId, signal) {
    signal.throwIfAborted(); const root = await resolveRoot(sessionId, signal); signal.throwIfAborted();
    if (typeof root !== 'string' || !path.isAbsolute(root) || root.includes('\0')) throw fail('Current session has no absolute project root', 409, 'NO_PROJECT_ROOT');
    let real;
    try {real = await fs.realpath(root); if (!(await fs.stat(real)).isDirectory()) throw new Error();}
    catch {throw fail('Current project root is unavailable', 409, 'NO_PROJECT_ROOT');}
    if (real === path.parse(real).root) throw fail('Filesystem root cannot be searched', 409, 'NO_PROJECT_ROOT');
    return real;
  }
  async function changedPaths(input, root, signal) {
    if (input.changedOnly === undefined || input.changedOnly === false) return null;
    if (typeof readGit !== 'function') throw fail('Git changes are unavailable for this project', 503, 'GIT_UNAVAILABLE');
    const metadata = await directoryMetadata(root, '', signal, 'directory');
    const files = await readGit(root, signal);
    if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
    await recheckDirectoryMetadata(metadata, signal);
    return new Set(files.filter(file => file.status !== 'deleted').map(file => file.path));
  }
  function environment(root) {
    const safe = (process.env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir) && dir !== root && !inside(root, dir));
    return {...process.env, PATH: safe.join(path.delimiter), RIPGREP_CONFIG_PATH: '', RG_OPTIONS: ''};
  }
  function run(executable, args, {root, signal, input, inputs = [], cap, onRecord, separator = 10, budget, deadline}) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let child, pending = Buffer.alloc(0), bytes = 0, stderr = '', stopped = false, settled = false, timedOut = false, timer;
      const finish = (error, value) => {if (settled) return; settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(value);};
      const stop = () => {stopped = true; pending = Buffer.alloc(0); child.kill('SIGKILL'); for (const stream of [child.stdin, ...(child.stdio?.slice(3) ?? [])]) stream?.destroy();};
      const abort = () => {stop(); finish(signal.reason ?? aborted());};
      try {child = spawn(executable, args, {cwd: root, env: environment(root), shell: false, stdio: ['pipe', 'pipe', 'pipe', ...inputs.map(() => 'pipe')]});}
      catch (error) {finish(error); return;}
      signal.addEventListener('abort', abort, {once: true});
      child.on('error', error => finish(error));
      for (const stream of [child.stdin, ...inputs.map((_, index) => child.stdio[index + 3])]) {
        stream.on('error', error => {if (error.code !== 'EPIPE' && !stopped) {stop(); finish(fail('Cannot send text to ripgrep', 503, 'RG_FAILED'));}});
      }
      child.stderr.on('data', chunk => {if (stderr.length < 4096) stderr += chunk.toString('utf8').slice(0, 4096 - stderr.length);});
      child.stdout.on('data', chunk => {
        if (settled || stopped) return;
        bytes += chunk.length; if (budget) budget.remaining -= chunk.length;
        if (bytes > cap || (budget && budget.remaining < 0)) {stop(); return;}
        pending = Buffer.concat([pending, chunk]); let index;
        while (!stopped && (index = pending.indexOf(separator)) !== -1) {
          const record = pending.subarray(0, index); pending = pending.subarray(index + 1);
          try {if (onRecord?.(record) === false) stop();} catch {stop(); finish(fail('Invalid ripgrep output', 503, 'RG_FAILED'));}
        }
      });
      child.on('close', code => {
        if (!stopped && pending.length && onRecord) {try {if (onRecord(pending) === false) stopped = true;} catch {finish(fail('Invalid ripgrep output', 503, 'RG_FAILED')); return;}}
        if (code !== 0 && code !== 1 && !stopped) {
          const pattern = /regex parse error|regex syntax error|error parsing flag.*glob|invalid glob/iu.test(stderr);
          const detail = /bad file descriptor/iu.test(stderr) ? ' (snapshot descriptor unavailable)' : /too many open files/iu.test(stderr) ? ' (host descriptor limit)' : /permission denied/iu.test(stderr) ? ' (permission denied)' : '';
          finish(fail(pattern ? 'Invalid regex or glob filter (ripgrep default regex syntax)' : 'ripgrep search failed' + detail, pattern ? 400 : 503, pattern ? 'INVALID_PATTERN' : 'RG_FAILED'));
        } else finish(null, {stopped, deadline: timedOut});
      });
      if (signal.aborted) {abort(); return;}
      if (deadline !== undefined) timer = setTimeout(() => {timedOut = true; stop();}, Math.max(0, deadline - Date.now()));
      child.stdin.end(input ?? '');
      // Fully close flushed snapshot sockets: a half-open /dev/fd socket can
      // otherwise leave rg waiting for EOF on macOS. Buffered bytes remain readable.
      inputs.forEach((data, index) => {const stream = child.stdio[index + 3]; stream.end(data, () => stream.destroy());});
    });
  }
  async function executable(root, signal) {
    const paths = (process.env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir)).map(dir => path.join(dir, 'rg'));
    for (const proposed of rgPaths ?? [...paths, '/opt/homebrew/bin/rg', '/usr/local/bin/rg', '/usr/bin/rg', '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar.unpacked/node_modules/@vscode/ripgrep/bin/rg']) {
      let candidate;
      try {candidate = await fs.realpath(proposed);} catch {continue;}
      if (candidate === root || inside(root, candidate)) continue;
      try {await run(candidate, ['--no-config', '--version'], {root, signal, cap: 8192}); return candidate;}
      catch (error) {signal.throwIfAborted(); if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) throw error;}
    }
    throw fail('ripgrep (rg) is unavailable; install ripgrep or configure a host executable path', 503, 'RG_UNAVAILABLE');
  }
  async function readText(root, relative, signal, budget) {
    relativeFile(relative);
    if (protectedFile(relative)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
    const absolute = path.resolve(root, relative);
    if (!inside(root, absolute)) throw fail('Path escapes the project', 403, 'UNSAFE_PATH');
    let current = root, handle;
    // Queue the reservation synchronously, before any stat can finish out of order.
    let releaseBudget;
    const previousBudget = budget?.tail;
    if (budget) {
      const ready = new Promise(resolve => {releaseBudget = resolve;});
      budget.tail = Promise.resolve(previousBudget).then(() => ready);
    }
    try {
      for (const component of relative.split('/')) {
        current = path.join(current, component); const stat = await fs.lstat(current);
        if (stat.isSymbolicLink()) throw fail('Symlink paths are not allowed', 403, 'UNSAFE_PATH');
        if (current !== absolute && !stat.isDirectory()) throw fail('Invalid parent directory', 403, 'UNSAFE_PATH');
      }
      if (await fs.realpath(absolute) !== absolute) throw fail('Path changed during validation', 409, 'UNSAFE_PATH');
      handle = await fs.open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = await handle.stat();
      if (!stat.isFile()) throw fail('Path is not a regular text file', 400, 'NOT_TEXT');
      if (stat.size > limits.maxFileBytes) throw fail('File exceeds the text search size limit', 400, 'FILE_TOO_LARGE');
      if (budget) {
        await previousBudget; signal.throwIfAborted();
        if (budget.exhausted || budget.remaining < stat.size) {
          budget.exhausted = true;
          throw fail('Total text byte limit reached', 400, 'BYTE_BUDGET');
        }
        budget.remaining -= stat.size;
        releaseBudget();
      }
      const entry = await fs.lstat(absolute);
      if (entry.isSymbolicLink() || entry.ino !== stat.ino || entry.dev !== stat.dev || await fs.realpath(absolute) !== absolute) throw fail('Path changed during validation', 409, 'UNSAFE_PATH');
      const buffer = Buffer.alloc(Math.min(stat.size + 1, limits.maxFileBytes + 1)); let count = 0;
      while (count < buffer.length) {signal.throwIfAborted(); const {bytesRead} = await handle.read(buffer, count, buffer.length - count, count); if (!bytesRead) break; count += bytesRead;}
      if (count > limits.maxFileBytes || count > stat.size) throw fail('File changed or exceeds the text search size limit', 409, 'FILE_TOO_LARGE');
      const data = buffer.subarray(0, count);
      if (data.includes(0)) throw fail('Binary files are not searchable', 400, 'NOT_TEXT');
      let text; try {text = decoder.decode(data);} catch {throw fail('File is not valid UTF-8 text', 400, 'NOT_TEXT');}
      return {absolute, data, text};
    } catch (error) {if (error instanceof SearchError || signal.aborted) throw error; throw fail('Project file is unavailable', 404, 'FILE_UNAVAILABLE');}
    finally {releaseBudget?.(); await handle?.close();}
  }
  function scanArgs(input, paths = ['-']) {
    return ['--no-config', '--engine', 'default', '--json', '--color', 'never', '--regex-size-limit', '1M', '--dfa-size-limit', '4M', ...(input.regex ? [] : ['--fixed-strings']), ...(input.wholeWord ? ['--word-regexp'] : []), input.caseSensitive ? '--case-sensitive' : '--ignore-case', '-e', input.query, '--threads', '1', '--', ...paths];
  }
  // Fresh baseline discovery is mandatory: positive globs must not override ignores.
  async function discover(root, rg, signal, {include = [], exclude = [], directory = '', deadline, onCandidate, changed}, coverage, partial) {
    const args = ['--no-config', '--files', '--null', '--hidden', '--no-require-git', '--no-ignore-parent'];
    const exclusions = [...exclude, ...OMIT].flatMap(glob => ['--glob', '!' + glob]);
    const candidates = new Set();
    const collect = async (globs, accept) => {
      const result = await run(rg, [...args, ...globs, ...exclusions, '--', '.'], {
        root, signal, separator: 0, cap: limits.maxDiscoveryBytes, deadline, onRecord(record) {
          let name;
          try {name = decoder.decode(record).replace(/^\.\//u, ''); relativeFile(name);}
          catch {partial('unsupported-path', 'Some unsupported file paths were skipped'); return;}
          if (!globs.length) coverage.discoveredFiles++;
          if (!protectedFile(name) && (!directory || name.startsWith(directory + '/')) && (!changed || changed.has(name)) && accept(name) === false) return false;
          if (Date.now() >= deadline) return false;
        },
      });
      if (result.stopped) partial(result.deadline || Date.now() >= deadline ? 'deadline' : 'discovery-bytes', 'File discovery budget reached; results are partial');
    };
    await collect([], name => onCandidate ? onCandidate(name) : candidates.add(name));
    if (!include.length) return [...candidates];
    const selected = new Set();
    await collect(include.flatMap(glob => ['--glob', glob]), name => {if (candidates.has(name)) selected.add(name);});
    return [...selected];
  }
  async function authorizedText(input, signal, requireSearchHit = false) {
    const root = await rootFor(input.sessionId, signal);
    if (input.root !== undefined && input.root !== root) throw fail('Current project changed; reopen the file', 409, 'ROOT_CHANGED');
    if (protectedFile(input.path)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
    if (requireSearchHit && (searchedRoots.get(input.sessionId)?.root !== root || !searchedRoots.get(input.sessionId)?.hits.has(input.path))) throw fail('Result expired; search again', 409, 'RESULT_EXPIRED');
    const rg = await executable(root, signal); let eligible = false;
    const components = input.path.split('/');
    // Explicit ignore files have lower precedence than the project's normal
    // ignore sources. Keep traversal rooted and prune everything but the
    // selected branch without overriding project ignores.
    const patterns = [];
    let prefix = '/';
    for (const [index, name] of components.entries()) {
      patterns.push(prefix + '*');
      prefix += literalGlob(name) + (index < components.length - 1 ? '/' : '');
      patterns.push('!' + prefix);
    }
    const scope = await fs.mkdtemp(path.join(tmpdir(), 'deepsearch-scope-'));
    try {
      const ignore = path.join(scope, 'scope.ignore');
      await fs.writeFile(ignore, patterns.join('\n') + '\n', {mode: 0o600, signal});
      // Project unignore rules can still admit unrelated entries. A type
      // filter narrows emitted names without overriding ignores. Since colon
      // separates the type definition, match it conservatively and compare
      // the full output path exactly below.
      const basename = literalGlob(components.at(-1)).replace(/:/gu, '?');
      await run(rg, ['--no-config', '--files', '--null', '--hidden', '--no-require-git', '--no-ignore-parent',
        '--ignore-file', ignore, '--max-depth', String(components.length), '--type-add', 'deepsearchtarget:' + basename, '--type', 'deepsearchtarget',
        ...OMIT.flatMap(glob => ['--glob', '!' + glob]), '--', '.'], {
        root, signal, separator: 0, cap: limits.maxDiscoveryBytes, deadline: Date.now() + limits.scanTimeoutMs,
        onRecord(record) {if (decoder.decode(record).replace(/^\.\//u, '') === input.path) {eligible = true; return false;}},
      });
    } finally {await fs.rm(scope, {recursive: true, force: true});}
    if (!eligible) throw fail('Project file is excluded, unavailable or discovery was incomplete', 409, 'RESULT_EXPIRED');
    const file = await readText(root, input.path, signal);
    if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; reopen the file', 409, 'ROOT_CHANGED');
    return {root, ...file};
  }
  // Metadata only: listing never opens/reads project file bodies. Recheck every
  // component so a replaced ancestor is not accepted as a safe directory witness.
  async function directoryMetadata(root, relative, signal, kind) {
    const components = relative ? relativeFile(relative).split('/') : [];
    if (relative && protectedFile(relative)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
    let current = root; const chain = [];
    try {
      for (let index = -1; index < components.length; index++) {
        signal.throwIfAborted();
        if (index >= 0) current = path.join(current, components[index]);
        const stat = await fs.lstat(current);
        const final = index === components.length - 1;
        if (stat.isSymbolicLink() || (!(final && kind === 'file') && !stat.isDirectory()) ||
          (final && kind === 'file' && !stat.isFile())) throw fail('Unsafe or changed project path', 403, 'UNSAFE_PATH');
        chain.push({absolute: current, ino: stat.ino, dev: stat.dev});
      }
      if (await fs.realpath(current) !== current) throw fail('Project path changed', 409, 'UNSAFE_PATH');
      await recheckDirectoryMetadata(chain, signal);
      return chain;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof SearchError) throw error;
      throw fail('Project directory or entry is unavailable', 404, 'DIRECTORY_UNAVAILABLE');
    }
  }
  async function recheckDirectoryMetadata(chain, signal) {
    for (const previous of chain) {
      signal.throwIfAborted();
      let stat; try {stat = await fs.lstat(previous.absolute);} catch {throw fail('Project path changed', 409, 'UNSAFE_PATH');}
      if (stat.isSymbolicLink() || stat.ino !== previous.ino || stat.dev !== previous.dev) throw fail('Project path changed', 409, 'UNSAFE_PATH');
    }
  }
  return {
    async info(input, signal) {
      object(input, ['sessionId']);
      // Root-only control-plane checks must remain available while search slots are full.
      return operation(signal, async signal => ({root: await rootFor(input.sessionId, signal)}), true);
    },
    async withExpectedRoot(input, signal, read) {
      object(input, ['sessionId', 'root']); expectedRoot(input, true);
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal);
        if (input.root !== root) throw fail('Current project changed; reload Git decorations', 409, 'ROOT_CHANGED');
        const metadata = await directoryMetadata(root, '', signal, 'directory');
        const files = await read(root, signal);
        if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; reload Git decorations', 409, 'ROOT_CHANGED');
        await recheckDirectoryMetadata(metadata, signal);
        signal.throwIfAborted();
        return {root, files};
      });
    },
    async directory(input, signal) {
      object(input, ['sessionId', 'root', 'directory', 'query', 'cursor']); expectedRoot(input, true);
      if (typeof input.directory !== 'string') throw fail('directory must be an empty string or relative project directory');
      const directory = input.directory === '' ? '' : relativeFile(input.directory), query = input.query ?? '';
      if (typeof query !== 'string' || query.length > limits.queryLength || /[\x00-\x1f\x7f]/u.test(query)) throw fail('query must contain at most 256 characters on one line');
      if (input.query === null || (input.cursor !== undefined && (typeof input.cursor !== 'string' || (input.cursor !== '' && !/^[a-f0-9-]{36}$/u.test(input.cursor))))) throw fail('Invalid directory query or cursor');
      if (directory && protectedFile(directory)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal);
        if (input.root !== root) throw fail('Current project changed; reload the tree', 409, 'ROOT_CHANGED');
        const rootMetadata = await directoryMetadata(root, '', signal, 'directory');
        const now = Date.now();
        for (const [key, value] of directoryCursors) if (value.expires <= now) directoryCursors.delete(key);
        const cursor = input.cursor ? directoryCursors.get(input.cursor) : null;
        if (input.cursor && (!cursor || cursor.sessionId !== input.sessionId || cursor.root !== root || cursor.directory !== directory || cursor.query !== query ||
          cursor.rootIno !== rootMetadata[0].ino || cursor.rootDev !== rootMetadata[0].dev)) throw fail('Directory cursor expired or does not match this request; reload the tree', 409, 'CURSOR_EXPIRED');
        const response = {root, directory, entries: [], nextCursor: null, complete: false,
          warnings: ['Only directories with eligible descendant files are shown; empty or fully ignored directories are omitted.']};
        let limited = false;
        const partial = (_reason, message) => {limited = true; if (response.warnings.length < 16 && !response.warnings.includes(message)) response.warnings.push(message);};
        const deadline = Date.now() + Math.min(limits.scanTimeoutMs, Math.floor(limits.timeoutMs * 0.8));
        const rg = await executable(root, signal), candidates = new Map();
        const prefix = directory ? directory + '/' : '', needle = query.toLowerCase();
        let parentWitness;
        // No positive globs, explicit ignored paths, --follow, or cached filename
        // results: only fresh baseline rg output can establish eligibility.
        await discover(root, rg, signal, {directory, deadline, onCandidate(witness) {
          parentWitness ??= witness;
          const suffix = witness.slice(prefix.length), name = suffix.split('/')[0], entryPath = prefix + name;
          if (!entryPath.toLowerCase().includes(needle)) return;
          if (!candidates.has(entryPath)) {
            if (candidates.size >= limits.maxDirectoryEntries) {partial('entry-limit', 'Directory candidate budget reached; refresh to retry.'); return false;}
            candidates.set(entryPath, {name, path: entryPath, kind: suffix.includes('/') ? 'directory' : 'file', witness});
          }
        }}, {discoveredFiles: 0}, partial);
        if (directory && !parentWitness) throw fail('Directory is excluded, unavailable or discovery was incomplete', 409, 'RESULT_EXPIRED');
        const metadata = await directoryMetadata(root, directory, signal, 'directory');
        if (directory) await directoryMetadata(root, parentWitness, signal, 'file');
        const ordered = [...candidates.values()].map(entry => ({...entry, key: (entry.kind === 'directory' ? '0:' : '1:') + entry.path}))
          .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
        let hasMore = false, lastKey;
        const pageMetadata = [];
        for (const entry of ordered) {
          signal.throwIfAborted();
          if (cursor && entry.key <= cursor.after) continue;
          if (Date.now() >= deadline) {partial('deadline', 'Directory listing time budget reached; refresh to retry.'); break;}
          try {
            // Validate the descendant witness as well as the emitted direct child.
            await directoryMetadata(root, entry.witness, signal, 'file');
            const chain = await directoryMetadata(root, entry.path, signal, entry.kind);
            if (response.entries.length === limits.directoryPageSize) {hasMore = true; break;}
            response.entries.push({name: entry.name, path: entry.path, kind: entry.kind}); pageMetadata.push(chain); lastKey = entry.key;
          } catch (error) {signal.throwIfAborted(); partial('changed-entry', 'Some entries changed or were unavailable; refresh to retry.');}
        }
        if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; reload the tree', 409, 'ROOT_CHANGED');
        await recheckDirectoryMetadata(rootMetadata, signal); await recheckDirectoryMetadata(metadata, signal);
        for (const chain of pageMetadata) await recheckDirectoryMetadata(chain, signal);
        signal.throwIfAborted();
        if (hasMore) {
          const token = randomUUID();
          directoryCursors.set(token, {sessionId: input.sessionId, root, directory, query, after: lastKey,
            rootIno: rootMetadata[0].ino, rootDev: rootMetadata[0].dev, expires: Date.now() + limits.directoryCursorTtlMs});
          while (directoryCursors.size > limits.maxDirectoryCursors) directoryCursors.delete(directoryCursors.keys().next().value);
          response.nextCursor = token;
        }
        if (hasMore || cursor) response.warnings.push('Pages are freshly authorized, not a filesystem snapshot; changes before the cursor may require a refresh.');
        response.complete = !limited && !hasMore;
        return response;
      });
    },
    async filenames(input, signal) {
      object(input, ['sessionId', 'query', 'include', 'exclude', 'directory', 'changedOnly']);
      if (input.changedOnly !== undefined && typeof input.changedOnly !== 'boolean') throw fail('changedOnly must be boolean');
      if (typeof input.query !== 'string' || input.query.length > limits.queryLength || /[\x00-\x1f\x7f]/u.test(input.query)) throw fail('query must contain at most 256 characters on one line');
      const include = filters(input.include, 'include'), exclude = filters(input.exclude, 'exclude'), directory = directoryFilter(input.directory);
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal), rg = await executable(root, signal);
        const coverage = {discoveredFiles: 0, eligibleFiles: 0, scannedFiles: 0, skippedFiles: 0, scannedBytes: 0, complete: false, reasons: []};
        const response = {root, files: [], truncated: false, warnings: [], coverage};
        const partial = (reason, message) => {response.truncated = true; if (!coverage.reasons.includes(reason)) coverage.reasons.push(reason); if (!response.warnings.includes(message) && response.warnings.length < 16) response.warnings.push(message);};
        const deadline = Date.now() + Math.min(limits.scanTimeoutMs, Math.floor(limits.timeoutMs * 0.8));
        const changed = await changedPaths(input, root, signal);
        const selected = await discover(root, rg, signal, {include, exclude, directory, deadline, changed}, coverage, partial);
        const query = input.query.toLowerCase();
        const rank = name => {const base = path.posix.basename(name).toLowerCase(); return base === query ? 0 : base.startsWith(query) ? 1 : base.includes(query) ? 2 : 3;};
        const matches = selected.filter(name => name.toLowerCase().includes(query)).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
        coverage.eligibleFiles = matches.length;
        const budget = {remaining: limits.maxTotalBytes};
        // Only query-matching names need text validation. Empty UTF-8 snapshots qualify.
        for (const name of matches) {
          signal.throwIfAborted();
          if (Date.now() >= deadline) {partial('deadline', 'Filename search time budget reached'); break;}
          if (response.files.length >= limits.maxResultFiles) {partial('result-limit', 'Filename result limit reached'); break;}
          try {
            const file = await readText(root, name, signal, budget);
            coverage.scannedFiles++; coverage.scannedBytes += file.data.length;
            response.files.push({path: name});
          } catch (error) {
            signal.throwIfAborted(); coverage.skippedFiles++;
            if (error.code === 'BYTE_BUDGET') {partial('total-bytes', 'Total text byte budget reached'); break;}
            if (error.code === 'FILE_TOO_LARGE') partial('file-bytes', 'Oversized files were skipped');
            else if (!['NOT_TEXT', 'UNSAFE_PATH'].includes(error.code)) partial('unavailable-file', 'Some project files were unavailable');
          }
        }
        if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
        coverage.complete = !response.truncated;
        return response;
      });
    },
    async fileResolve(input, signal) {
      object(input, ['sessionId', 'path', 'root']); relativeFile(input.path); expectedRoot(input, true);
      return operation(signal, async signal => {const file = await authorizedText(input, signal); return {root: file.root, path: file.absolute, line: 1};});
    },
    async context(input, signal) {
      object(input, ['sessionId', 'path', 'line', 'root']); relativeFile(input.path); expectedRoot(input, true);
      if (!Number.isSafeInteger(input.line) || input.line < 1) throw fail('line must be a positive integer');
      return operation(signal, async signal => {
        const file = await authorizedText(input, signal);
        const all = file.text ? file.text.split('\n') : [''];
        if (file.text.endsWith('\n')) all.pop();
        if (input.line > all.length) throw fail('Line no longer exists in the file', 409, 'INVALID_LINE');
        const fromLine = Math.max(1, input.line - 3);
        const lines = all.slice(fromLine - 1, input.line + 3).map(text => snippet(text.replace(/\r$/u, ''), [], limits.snippetLength).text);
        return {root: file.root, path: input.path, fromLine, lines, line: input.line};
      });
    },
    async search(input, signal, onProgress) {
      object(input, ['sessionId', 'query', 'caseSensitive', 'regex', 'wholeWord', 'include', 'exclude', 'directory', 'changedOnly']);
      if (typeof input.query !== 'string' || !input.query.trim() || input.query.length > limits.queryLength || /[\x00\r\n]/u.test(input.query)) throw fail('query must contain 1–256 characters on one line');
      for (const key of ['caseSensitive', 'regex', 'wholeWord', 'changedOnly']) if (input[key] !== undefined && typeof input[key] !== 'boolean') throw fail(key + ' must be boolean');
      const include = filters(input.include, 'include'), exclude = filters(input.exclude, 'exclude'), directory = directoryFilter(input.directory);
      return operation(signal, async signal => {
        const started = performance.now();
        const metrics = {discoveryMs: 0, readMs: 0, rgMs: 0, rgProcesses: 0, readFiles: 0, firstMatchMs: null, firstProgressMs: null, totalMs: 0, cacheHits: 0, cacheMisses: 0, cacheEntries: 0, cacheBytes: 0};
        const root = await rootFor(input.sessionId, signal), rg = await executable(root, signal), args = scanArgs(input);
        metrics.rgProcesses += 2;
        await run(rg, args, {root, signal, cap: 8192});
        const coverage = {discoveredFiles: 0, eligibleFiles: 0, scannedFiles: 0, skippedFiles: 0, scannedBytes: 0, complete: false, reasons: []};
        const response = {root, files: [], matchCount: 0, truncated: false, warnings: [], coverage, metrics};
        let lastProgress = -Infinity, reportedMatches = 0;
        const progress = async () => {
          if (typeof onProgress !== 'function') return;
          const now = performance.now();
          if (now - lastProgress < 100 && !(response.matchCount && !reportedMatches)) return;
          signal.throwIfAborted();
          if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
          lastProgress = now; reportedMatches = response.matchCount;
          if (metrics.firstProgressMs === null) metrics.firstProgressMs = now - started;
          const snapshot = structuredClone({...response, coverage: {...coverage, complete: false},
            metrics: {...metrics, totalMs: now - started, cacheEntries: snapshotIndex.size, cacheBytes}});
          try {Promise.resolve(onProgress(snapshot)).catch(() => {});} catch { /* observers cannot fail search */ }
        };
        const partial = (reason, message) => {
          response.truncated = true;
          if (!coverage.reasons.includes(reason)) coverage.reasons.push(reason);
          if (!response.warnings.includes(message) && response.warnings.length < 16) response.warnings.push(message);
        };
        const deadline = Date.now() + Math.min(limits.scanTimeoutMs, Math.floor(limits.timeoutMs * 0.8));
        const expired = () => Date.now() >= deadline;
        const changed = await changedPaths(input, root, signal);
        const discoveryStarted = performance.now();
        const discoveryArgs = ['--no-config', '--files', '--null', '--hidden', '--no-require-git', '--no-ignore-parent'];
        const exclusions = [...exclude, ...OMIT].flatMap(glob => ['--glob', '!' + glob]);
        const candidates = [];
        // Parse every path within the byte/deadline budget, never a first-N sample.
        metrics.rgProcesses++;
        const discovery = await run(rg, [...discoveryArgs, ...exclusions, '--', '.'],
          {root, signal, separator: 0, cap: limits.maxDiscoveryBytes, deadline, onRecord(record) {
            coverage.discoveredFiles++;
            let name; try {name = decoder.decode(record).replace(/^\.\//u, ''); relativeFile(name);}
            catch {coverage.skippedFiles++; partial('unsupported-path', 'Some unsupported file paths were skipped'); return;}
            if (!protectedFile(name) && (!directory || name.startsWith(directory + '/')) && (!changed || changed.has(name))) candidates.push(name);
            if (expired()) return false;
          }});
        if (discovery.stopped) partial(discovery.deadline || expired() ? 'deadline' : 'discovery-bytes', 'File discovery budget reached; narrow the include filters');
        // Positive rg globs override gitignore. Intersect with the unfiltered baseline
        // before ANY content budget is spent, so ignored/secret files cannot re-enter.
        let selected = candidates;
        if (include.length) {
          const allowed = new Set(candidates), filteredNames = [];
          metrics.rgProcesses++;
          const filtered = await run(rg, [...discoveryArgs, ...include.flatMap(glob => ['--glob', glob]), ...exclusions, '--', '.'],
            {root, signal, separator: 0, cap: limits.maxDiscoveryBytes, deadline, onRecord(record) {
              let name; try {name = decoder.decode(record).replace(/^\.\//u, '');} catch {return;}
              if (allowed.has(name)) filteredNames.push(name);
              if (expired()) return false;
            }});
          if (filtered.stopped) partial(filtered.deadline || expired() ? 'deadline' : 'discovery-bytes', 'Filtered discovery budget reached; results are partial');
          selected = filteredNames;
        }
        metrics.discoveryMs = performance.now() - discoveryStarted;
        selected.sort(); coverage.eligibleFiles = selected.length;
        const outputBudget = {remaining: limits.maxOutputBytes}, readBudget = {remaining: limits.maxTotalBytes};
        let batch = [], batchBytes = 0, stopScanning = false;
        const flush = async () => {
          if (!batch.length || stopScanning) return;
          const files = batch; batch = []; batchBytes = 0;
          // rg sees validated snapshot bytes only, NEVER project filenames to reopen.
          // Literal queries cannot span LF. Frame validated snapshots with LF and map
          // global line numbers back to files: one portable stdin, no descriptor fanout.
          // Regex retains separate streams (capped at 32) for file-local anchors.
          const joined = !input.regex, piped = !joined && process.platform !== 'win32';
          const paths = piped ? files.map((_, index) => '/dev/fd/' + (index + 3)) : ['-'];
          const byPath = new Map(paths.map((name, index) => [piped ? name : '<stdin>', files[index]]));
          let nextLine = 1;
          const framed = joined ? files.map(file => {
            const start = nextLine;
            let lines = 0, offset = -1; while ((offset = file.data.indexOf(10, offset + 1)) !== -1) lines++;
            const needsLF = !file.data.length || file.data.at(-1) !== 10;
            nextLine += lines + (needsLF ? 1 : 0);
            return {file, start, end: nextLine, needsLF, data: needsLF ? Buffer.concat([file.data, Buffer.from('\n')]) : file.data};
          }) : [];
          const stdin = joined ? Buffer.concat(framed.map(entry => entry.data)) : files[0].data;
          const matchesByFile = new Map();
          // Content-addressed batch index: every name is freshly discovered and every
          // byte freshly read through readText before cache lookup. Never trust mtime.
          const digest = createHash('sha256').update(JSON.stringify([input.sessionId, root, rg, input.query, !!input.regex, !!input.caseSensitive, !!input.wholeWord, directory, include, exclude]));
          for (const file of files) digest.update(JSON.stringify([file.name, file.data.length])).update(file.data);
          const key = digest.digest('hex'), cached = snapshotIndex.get(key);
          const records = []; let recordBytes = 0;
          const onRecord = record => {
              const event = JSON.parse(record.toString('utf8'));
              if (!['match', 'end'].includes(event.type)) return;
              const data = event.data;
              if (joined && data.path?.text !== '<stdin>') throw new Error();
              if (event.type === 'end' && joined) return;
              const frame = joined ? framed.find(entry => data.line_number >= entry.start && data.line_number < entry.end) : null;
              const file = joined ? frame?.file : byPath.get(data.path?.text);
              if (!file) throw new Error();
              if (event.type === 'end') {coverage.scannedFiles++; coverage.scannedBytes += file.data.length; return;}
              const line = joined ? data.line_number - frame.start + 1 : data.line_number;
              if (typeof data.lines?.text !== 'string' || !Number.isSafeInteger(data.line_number) || !Array.isArray(data.submatches)) throw new Error();
              let matches = matchesByFile.get(file.name);
              if (!matches) {
                if (response.files.length >= limits.maxResultFiles) {partial('result-limit', 'Search result limit reached'); return false;}
                matches = []; matchesByFile.set(file.name, matches); response.files.push({path: file.name, matches});
              }
              const text = data.lines.text.replace(joined && frame.needsLF && data.line_number === frame.end - 1 ? /\n$/u : /\r?\n$/u, ''), raw = Buffer.from(data.lines.text, 'utf8'), ranges = [];
              for (const sub of data.submatches) {
                if (response.matchCount + ranges.length >= limits.maxMatches) break;
                ranges.push([raw.subarray(0, sub.start).toString('utf8').length, raw.subarray(0, sub.end).toString('utf8').length]);
              }
              const view = snippet(text, ranges, limits.snippetLength);
              if (view.ranges.length && metrics.firstMatchMs === null) metrics.firstMatchMs = performance.now() - started;
              if (view.ranges.length) {matches.push({line, ...view}); response.matchCount += view.ranges.length;}
              if (view.ranges.length < data.submatches.length) partial('snippet-limit', 'Some line matches exceeded snippet or result limits');
              if (response.matchCount >= limits.maxMatches) {partial('result-limit', 'Search result limit reached'); return false;}
            };
          let scan;
          const rgStarted = performance.now();
          if (cached) {
            metrics.cacheHits += files.length;
            snapshotIndex.delete(key); snapshotIndex.set(key, cached);
            scan = {stopped: false};
            for (const record of cached.records) {
              signal.throwIfAborted(); outputBudget.remaining -= record.length + 1;
              if (expired() || outputBudget.remaining < 0 || onRecord(record) === false) {scan.stopped = true; break;}
            }
          } else {
            metrics.cacheMisses += files.length; metrics.rgProcesses++;
            scan = await run(rg, scanArgs(input, paths), {root, signal, cap: limits.maxOutputBytes, budget: outputBudget, deadline,
              ...(piped ? {inputs: files.map(file => file.data)} : {input: stdin}), onRecord(record) {
                recordBytes += record.length + 1;
                if (recordBytes <= limits.maxCacheBytes) records.push(Buffer.from(record));
                return onRecord(record);
              }});
            if (!scan.stopped && recordBytes <= limits.maxCacheBytes) remember(key, records, recordBytes + 128);
          }
          metrics.rgMs += performance.now() - rgStarted;
          // rg omits begin/end records for files without hits. On a successful scan
          // all snapshots were searched; on an early stop count only observed ends.
          if (!scan.stopped) {
            coverage.scannedFiles += joined ? files.length : files.length - matchesByFile.size;
            coverage.scannedBytes += files.filter(file => joined || !matchesByFile.has(file.name)).reduce((sum, file) => sum + file.data.length, 0);
          } else {partial(scan.deadline || expired() ? 'deadline' : 'output-limit', scan.deadline || expired() ? 'Search time budget reached; narrow the include filters' : 'Search output or result budget reached'); stopScanning = true;}
          await progress();
        };
        // One read group ahead overlaps secure I/O with rg. At most readConcurrency
        // handles and one extra group of snapshots; no directory-wide Promise.all.
        const readGroup = async index => {
          const readStarted = performance.now();
          const entries = await Promise.all(selected.slice(index, index + limits.readConcurrency).map(async name => {
            try {metrics.readFiles++; return {file: {name, ...await readText(root, name, signal, readBudget)}};}
            catch (error) {return {error};}
          }));
          metrics.readMs += performance.now() - readStarted;
          return entries;
        };
        let pendingReads;
        try {
        for (let index = 0; index < selected.length && !stopScanning; index += limits.readConcurrency) {
          signal.throwIfAborted();
          if (expired()) {partial('deadline', 'Search time budget reached; narrow the include filters'); break;}
          const entries = await (pendingReads ?? readGroup(index)); pendingReads = undefined;
          signal.throwIfAborted();
          const snapshots = entries.map(({file, error}) => {
            if (!error) return file;
            coverage.skippedFiles++;
            if (error.code === 'FILE_TOO_LARGE') partial('file-bytes', 'Oversized files were skipped');
            else if (error.code === 'BYTE_BUDGET') {partial('total-bytes', 'Total text byte budget reached'); stopScanning = true;}
            else if (error.code !== 'NOT_TEXT' && error.code !== 'UNSAFE_PATH') partial('unavailable-file', 'Some project files were unavailable');
            return null;
          });
          if (!stopScanning && !expired() && index + limits.readConcurrency < selected.length) pendingReads = readGroup(index + limits.readConcurrency);
          // Scan snapshots already reserved within budget even when the next read
          // exhausted it; otherwise the last valid batch would silently disappear.
          const exhausted = stopScanning; stopScanning = false;
          for (const file of snapshots) {
            if (!file || stopScanning) continue;
            // Default rg line mode reports no matches for zero bytes (even ^$, \A, \z).
            // Do not invent line 1, or reopen an already-closed empty /dev/fd socket.
            if (!file.data.length) {coverage.scannedFiles++; continue;}
            if (batch.length && (batchBytes + file.data.length > limits.maxBatchBytes || batch.length >= (input.regex ? Math.min(32, limits.maxBatchFiles) : limits.maxBatchFiles) || (input.regex && process.platform === 'win32'))) await flush();
            if (!stopScanning) {batch.push(file); batchBytes += file.data.length;}
          }
          if (exhausted) {await flush(); stopScanning = true;}
        }
        } finally {await pendingReads;}
        await flush();
        response.files = response.files.filter(file => file.matches.length).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
        coverage.complete = !response.truncated;
        if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
        searchedRoots.delete(input.sessionId); searchedRoots.set(input.sessionId, {root, hits:new Map(response.files.map(file => [file.path, new Set(file.matches.map(match => match.line))]))});
        if (searchedRoots.size > 32) searchedRoots.delete(searchedRoots.keys().next().value);
        metrics.cacheEntries = snapshotIndex.size; metrics.cacheBytes = cacheBytes;
        metrics.totalMs = performance.now() - started;
        return response;
      });
    },
    // Host-only authorization shared with editor reads/saves. Discovery is fresh;
    // a cached hit or metadata alone never establishes current ignore eligibility.
    async authorizeFile(input, signal, {requireSearchHit = false} = {}) {
      object(input, ['sessionId', 'path', 'root']); relativeFile(input.path);
      if (input.root !== undefined && (typeof input.root !== 'string' || !path.isAbsolute(input.root) || input.root.includes('\0'))) throw fail('root expectation must be an absolute path');
      return operation(signal, async signal => {
        const file = await authorizedText(input, signal, requireSearchHit);
        return {root: file.root, path: file.absolute};
      });
    },
    async resolve(input, signal) {
      object(input, ['sessionId', 'path', 'line', 'root']); relativeFile(input.path);
      if (!Number.isSafeInteger(input.line) || input.line < 1) throw fail('line must be a positive integer');
      if (input.root !== undefined && (typeof input.root !== 'string' || !path.isAbsolute(input.root) || input.root.includes('\0'))) throw fail('root expectation must be an absolute path');
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal);
        if ((input.root !== undefined && input.root !== root) || (searchedRoots.has(input.sessionId) && searchedRoots.get(input.sessionId).root !== root)) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
        if (protectedFile(input.path)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
        if (!searchedRoots.get(input.sessionId)?.hits.has(input.path)) throw fail('Result expired or was not returned by this search; search again', 409, 'RESULT_EXPIRED');
        const file = await readText(root, input.path, signal);
        const count = file.text.length ? file.text.split('\n').length - (file.text.endsWith('\n') ? 1 : 0) : 0;
        if (input.line > count) throw fail('Line no longer exists in the file', 409, 'INVALID_LINE');
        if (await rootFor(input.sessionId, signal) !== root) throw fail('Current project changed; search again', 409, 'ROOT_CHANGED');
        if (!searchedRoots.get(input.sessionId)?.hits.get(input.path)?.has(input.line)) throw fail('Result expired or was not returned by this search; search again', 409, 'RESULT_EXPIRED');
        return {root, path: file.absolute, line: input.line};
      });
    },
    dispose() {disposed = true; for (const controller of [...active, ...controls]) controller.abort(aborted()); searchedRoots.clear(); snapshotIndex.clear(); directoryCursors.clear(); cacheBytes = 0;},
  };
}
