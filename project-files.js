import {constants} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {SearchError} from './search-core.js?deepsearch=0.3.0';
import {relativeFile, protectedFile, inside} from './project-search.js';

export const EDITOR_MAX_FILE_BYTES = 512 * 1024;
// JSON can represent one text byte as six bytes (\u0001); search keeps its 16 KiB cap.
export const EDITOR_MAX_BODY_BYTES = EDITOR_MAX_FILE_BYTES * 6 + 16 * 1024;
const fail = (message, status = 400, code = 'INVALID_REQUEST') => new SearchError(message, status, code);
const conflict = () => fail('File or project changed; reload before saving', 409, 'EDITOR_CONFLICT');
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const identity = stat => [String(stat.dev), String(stat.ino), String(stat.mode)];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function inputOf(input, save) {
  const allowed = save ? ['sessionId', 'path', 'root', 'version', 'text'] : ['sessionId', 'path', 'root'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw fail('Invalid editor fields');
  if (typeof input.sessionId !== 'string' || !input.sessionId.trim() || input.sessionId.length > 512 || /[\x00-\x1f]/u.test(input.sessionId)) throw fail('Invalid sessionId');
  relativeFile(input.path);
  if (protectedFile(input.path)) throw fail('This project path is excluded', 403, 'UNSAFE_PATH');
  if ((save || input.root !== undefined) && (typeof input.root !== 'string' || !path.isAbsolute(input.root) || /[\x00-\x1f]/u.test(input.root))) throw fail('root expectation must be an absolute path');
  if (save && (typeof input.version !== 'string' || !/^[a-f0-9]{64}$/u.test(input.version))) throw fail('Invalid editor version');
  if (save && typeof input.text !== 'string') throw fail('text must be UTF-8 text');
}
function eolOf(text) {
  const crlf = text.includes('\r\n'), rest = text.replaceAll('\r\n', ''), lf = rest.includes('\n'), cr = rest.includes('\r');
  return Number(crlf) + Number(lf) + Number(cr) > 1 ? 'MIXED' : crlf ? 'CRLF' : lf ? 'LF' : cr ? 'CR' : 'NONE';
}

/** Only host callbacks authorize roots and current ignore policy. No process-cwd fallback. */
export function createProjectFiles({resolveRoot, authorizeFile} = {}) {
  if (typeof resolveRoot !== 'function' || typeof authorizeFile !== 'function') throw new TypeError('resolveRoot and authorizeFile are required');
  const secret = randomBytes(32), locks = new Map(), active = new Set();
  let disposed = false;
  const check = signal => {signal?.throwIfAborted(); if (disposed) throw fail('Editor service is disposed', 503, 'DISPOSED');};
  async function rootFor(sessionId, signal) {
    check(signal); const supplied = await resolveRoot(sessionId, signal); check(signal);
    if (typeof supplied !== 'string' || !path.isAbsolute(supplied) || supplied.includes('\0')) throw fail('Current project root is unavailable', 409, 'NO_PROJECT_ROOT');
    let root;
    try {root = await fs.realpath(supplied); if (!(await fs.stat(root)).isDirectory()) throw new Error();}
    catch {throw fail('Current project root is unavailable', 409, 'NO_PROJECT_ROOT');}
    if (root === path.parse(root).root) throw fail('Filesystem root cannot be edited', 409, 'NO_PROJECT_ROOT');
    return root;
  }
  async function lineage(root, relative, signal, cleanup = false) {
    const result = []; let current = root;
    for (const part of [null, ...relative.split('/').slice(0, -1)]) {
      if (!cleanup) check(signal); if (part !== null) current = path.join(current, part);
      const stat = await fs.lstat(current, {bigint: true});
      if (stat.isSymbolicLink() || !stat.isDirectory() || await fs.realpath(current) !== current) throw conflict();
      result.push(identity(stat));
    }
    return result;
  }
  async function snapshot(root, relative, signal) {
    const absolute = path.resolve(root, relative);
    if (!inside(root, absolute)) throw fail('Path escapes the project', 403, 'UNSAFE_PATH');
    let handle;
    try {
      const parents = await lineage(root, relative, signal), entry = await fs.lstat(absolute, {bigint: true});
      if (entry.isSymbolicLink()) throw conflict();
      handle = await fs.open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = await handle.stat({bigint: true});
      if (!stat.isFile()) throw fail('Path is not a regular text file', 400, 'NOT_TEXT');
      if (stat.size > BigInt(EDITOR_MAX_FILE_BYTES)) throw fail('File exceeds the 512 KiB editor limit', 413, 'FILE_TOO_LARGE');
      if (!same(identity(entry), identity(stat)) || await fs.realpath(absolute) !== absolute) throw conflict();
      const buffer = Buffer.alloc(Number(stat.size) + 1); let length = 0;
      while (length < buffer.length) {check(signal); const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length); if (!bytesRead) break; length += bytesRead;}
      const end = await handle.stat({bigint: true});
      if (length !== Number(stat.size) || stat.mtimeNs !== end.mtimeNs || stat.ctimeNs !== end.ctimeNs || stat.size !== end.size) throw conflict();
      const data = buffer.subarray(0, length);
      if (data.includes(0)) throw fail('Binary files cannot be edited', 400, 'NOT_TEXT');
      let text; try {text = decoder.decode(data);} catch {throw fail('File is not valid UTF-8 text', 400, 'NOT_TEXT');}
      if (!same(parents, await lineage(root, relative, signal)) || !same(identity(stat), identity(await fs.lstat(absolute, {bigint: true})))) throw conflict();
      return {absolute, data, text, parents, stat};
    } catch (error) {
      if (error instanceof SearchError || signal?.aborted) throw error;
      throw fail('Project file is unavailable', 404, 'FILE_UNAVAILABLE');
    } finally {await handle?.close();}
  }
  function versionOf(sessionId, root, relative, file) {
    const digest = createHash('sha256').update(file.data).digest('hex');
    return createHmac('sha256', secret).update(JSON.stringify([sessionId, root, relative, file.parents, identity(file.stat), String(file.stat.mtimeNs), String(file.stat.ctimeNs), digest])).digest('hex');
  }
  async function authorize(input, root, signal) {
    const result = await authorizeFile({sessionId: input.sessionId, path: input.path, root}, signal);
    check(signal);
    if (!result || result.root !== root || result.path !== path.resolve(root, input.path) || await rootFor(input.sessionId, signal) !== root) throw conflict();
  }
  async function operation(signal, action) {
    check(signal); if (active.size >= 16) throw fail('Too many editor operations', 429, 'BUSY');
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, {once: true}); active.add(controller);
    try {return await action(controller.signal);}
    finally {active.delete(controller); signal?.removeEventListener('abort', abort);}
  }
  async function locked(key, signal, action) {
    const previous = locks.get(key) ?? Promise.resolve(); let release;
    const gate = new Promise(resolve => {release = resolve;});
    const pending = previous.catch(() => {}).then(() => gate); locks.set(key, pending);
    try {await previous.catch(() => {}); check(signal); return await action();}
    finally {release(); if (locks.get(key) === pending) locks.delete(key);}
  }
  return {
    async read(input, signal) {
      inputOf(input, false);
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal);
        if (input.root !== undefined && input.root !== root) throw conflict();
        await authorize(input, root, signal);
        const file = await snapshot(root, input.path, signal);
        if (await rootFor(input.sessionId, signal) !== root) throw conflict();
        return {root, path: input.path, text: file.text, version: versionOf(input.sessionId, root, input.path, file), encoding: 'utf-8', eol: eolOf(file.text)};
      });
    },
    async save(input, signal) {
      inputOf(input, true);
      const data = Buffer.from(input.text, 'utf8');
      if (data.length > EDITOR_MAX_FILE_BYTES) throw fail('Text exceeds the 512 KiB editor limit', 413, 'FILE_TOO_LARGE');
      if (data.includes(0) || decoder.decode(data) !== input.text) throw fail('text must be valid UTF-8 without NUL', 400, 'NOT_TEXT');
      return operation(signal, async signal => {
        const root = await rootFor(input.sessionId, signal);
        if (input.root !== root) throw conflict();
        return locked(path.resolve(root, input.path), signal, async () => {
          let temporary, handle, temporaryParents, committed = false;
          try {
            await authorize(input, root, signal);
            const before = await snapshot(root, input.path, signal);
            const expected = versionOf(input.sessionId, root, input.path, before);
            if (!timingSafeEqual(Buffer.from(expected), Buffer.from(input.version))) throw conflict();
            temporaryParents = before.parents;
            temporary = path.join(path.dirname(before.absolute), '.deepsearch-editor-' + randomBytes(16).toString('hex') + '.tmp');
            handle = await fs.open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
            await handle.writeFile(data); await handle.chmod(Number(before.stat.mode & 0o777n)); await handle.sync();
            const staged = await handle.stat({bigint: true}); await handle.close(); handle = undefined;
            await authorize(input, root, signal);
            const staging = await snapshot(root, path.relative(root, temporary).split(path.sep).join('/'), signal);
            const current = await snapshot(root, input.path, signal);
            if (versionOf(input.sessionId, root, input.path, current) !== expected || !same(identity(staged), identity(staging.stat)) || staged.mtimeNs !== staging.stat.mtimeNs || staged.ctimeNs !== staging.stat.ctimeNs || !staging.data.equals(data)) throw conflict();
            if (await rootFor(input.sessionId, signal) !== root) throw conflict();
            check(signal);
            // Portable Node has no renameat/O_BENEATH compare-and-swap. Revalidation
            // narrows, but cannot eliminate, hostile external local filesystem races.
            await fs.rename(temporary, before.absolute); committed = true;
            // Rename is the commit point: cancellation cannot undo a completed write.
            const saved = await snapshot(root, input.path);
            if (!saved.data.equals(data) || !same(identity(staged), identity(saved.stat)) || await rootFor(input.sessionId) !== root) throw conflict();
            return {root, path: input.path, version: versionOf(input.sessionId, root, input.path, saved), text: saved.text};
          } catch (error) {
            if (committed) throw fail('Save was committed but could not be verified; reload to check disk state', 503, 'EDITOR_COMMIT_UNVERIFIED');
            if (signal.aborted) throw error;
            if (error instanceof SearchError) {
              if (['UNSAFE_PATH', 'ROOT_CHANGED', 'FILE_UNAVAILABLE', 'NOT_TEXT', 'FILE_TOO_LARGE'].includes(error.code)) throw conflict();
              throw error;
            }
            throw fail('Editor save failed; reload to verify disk state', 503, 'EDITOR_SAVE_FAILED');
          } finally {
            await handle?.close();
            if (temporary && !committed) {
              // Never follow a changed parent to clean up a path in another directory.
              try {if (same(temporaryParents, await lineage(root, input.path, undefined, true))) await fs.unlink(temporary);} catch {}
            }
          }
        });
      });
    },
    dispose() {disposed = true; for (const controller of active) controller.abort(new DOMException('Editor disposed', 'AbortError'));},
  };
}
