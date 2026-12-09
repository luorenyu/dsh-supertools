import {createSearchService, SearchError} from './search-core.js?deepsearch=0.3.0';
import {createProjectSearch} from './project-search.js';
import {createProjectJobs} from './project-jobs.js';
import {createProjectGit} from './project-git.js';
import {isAbsolute} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createProjectFiles, EDITOR_MAX_BODY_BYTES} from './project-files.js';

export const inject = ['sessionQuery', 'sessionController', 'workspaceController', 'connection', 'sessions'];
export const MAX_BODY_BYTES = 16 * 1024;

function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...extraHeaders,
  }});
}

export async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  request.signal.throwIfAborted();
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers.get('content-type') ?? ''))
    throw new SearchError('application/json content type required', 415, 'UNSUPPORTED_MEDIA_TYPE');
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > maxBytes))
    throw new SearchError('JSON body exceeds ' + (maxBytes / 1024) + ' KiB or has invalid Content-Length', 413, 'BODY_TOO_LARGE');
  const reader = request.body?.getReader();
  if (!reader) throw new SearchError('JSON body required');
  const chunks = []; let length = 0;
  try {
    while (true) {
      request.signal.throwIfAborted();
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new SearchError('JSON body exceeds ' + (maxBytes / 1024) + ' KiB', 413, 'BODY_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  request.signal.throwIfAborted();
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) {bytes.set(chunk, offset); offset += chunk.byteLength;}
  try {return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));}
  catch {throw new SearchError('Invalid JSON body');}
}

// Only the attached current-session host can authorize a search root. A client
// cwd, process cwd, or detached header must never silently broaden this scope.
export function projectRootOf(ctx, sessionId, signal) {
  signal?.throwIfAborted();
  const sessions = ctx.get?.('sessions') ?? ctx.sessions;
  const session = sessions?.get?.(sessionId);
  if (!session) throw new SearchError('当前会话未连接，请回到会话后重试', 409, 'PROJECT_SESSION_UNAVAILABLE');
  const workingDirectory = ctx.get?.('workingDirectory');
  const root = workingDirectory?.get?.(session) ?? session.header?.cwd;
  if (typeof root !== 'string' || !root || !isAbsolute(root))
    throw new SearchError('当前会话没有有效的项目目录', 409, 'PROJECT_ROOT_UNAVAILABLE');
  return root;
}

export function apply(ctx) {
  const service = createSearchService(ctx);
  const projectGit = createProjectGit();
  const projectSearch = createProjectSearch({resolveRoot: (id, signal) => projectRootOf(ctx, id, signal), readGit: projectGit.completeSnapshot});
  const projectJobs = createProjectJobs(projectSearch);
  const projectFiles = createProjectFiles({resolveRoot: (id, signal) => projectRootOf(ctx, id, signal),
    authorizeFile: (input, signal) => projectSearch.authorizeFile(input, signal)});
  // Host performs Host/Origin, authentication and owner checks before fetch,
  // and binds route registration cleanup to the plugin owner effect.
  const handler = (method, operation) => async request => {
    if (request.method !== method) return json({error: method + ' required', code: 'METHOD_NOT_ALLOWED'}, 405, {Allow: method});
    try {return json(await operation(request));}
    catch (error) {
      if (error instanceof SearchError && error.code === 'EDITOR_COMMIT_UNVERIFIED') return json({error: error.message, code: error.code}, error.status);
      if (request.signal.aborted || error?.name === 'AbortError') return json({error: 'Search cancelled', code: 'CANCELLED'}, 499);
      if (error instanceof SearchError) return json({error: error.message, code: error.code}, error.status);
      return json({error: 'History service unavailable', code: 'SERVICE_UNAVAILABLE'}, 503);
    }
  };
  ctx.connection.fetch.register({path: '/api/deepsearch/search', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => service.search(await readJson(request), request.signal))});
  ctx.connection.fetch.register({path: '/api/deepsearch/catalog', methods: ['GET'], requestBody: 'buffered',
    fetch: handler('GET', request => service.catalog(request.signal, new URL(request.url).searchParams.get('includeArchived') === 'true'))});
  ctx.connection.fetch.register({path: '/api/deepsearch/project-info', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectSearch.info(await readJson(request), request.signal))});
  ctx.connection.fetch.register({path: '/api/deepsearch/project-git', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectSearch.withExpectedRoot(await readJson(request), request.signal, projectGit.snapshot))});
  ctx.connection.fetch.register({path: '/api/deepsearch/project-git-diff', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => {
      const input = await readJson(request);
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => !['sessionId', 'root', 'path', 'revision'].includes(key)) ||
        typeof input.root !== 'string' || !isAbsolute(input.root) || typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(input.revision))
        throw new SearchError('Invalid Git diff fields');
      const {sessionId, root, path, revision} = input;
      const hunks = await projectGit.diff(root, path, async signal => {
        const file = await projectFiles.read({sessionId, root, path}, signal);
        if (file.version !== revision) throw new SearchError('File changed; reopen to see Git changes', 409, 'GIT_REVISION_CHANGED');
        return file.text;
      }, request.signal);
      return {root, path, revision, hunks};
    })});
  ctx.connection.fetch.register({path: '/api/deepsearch/project-search', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectSearch.search(await readJson(request), request.signal))});
  for (const [suffix, method] of [['start','start'],['poll','poll'],['cancel','cancel']]) {
    ctx.connection.fetch.register({path:'/api/deepsearch/project-search-'+suffix, methods:['POST'], requestBody:'buffered',
      fetch:handler('POST', async request => projectJobs[method](await readJson(request), request.signal))});
  }
  for (const [suffix, method] of [['editor-directory', 'directory'], ['project-filenames', 'filenames'], ['project-file-resolve', 'fileResolve'], ['project-context', 'context']]) {
    ctx.connection.fetch.register({path: '/api/deepsearch/' + suffix, methods: ['POST'], requestBody: 'buffered',
      fetch: handler('POST', async request => projectSearch[method](await readJson(request), request.signal))});
  }
  ctx.connection.fetch.register({path: '/api/deepsearch/project-resolve', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectSearch.resolve(await readJson(request), request.signal))});
  ctx.connection.fetch.register({path: '/api/deepsearch/editor-read', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectFiles.read(await readJson(request), request.signal))});
  ctx.connection.fetch.register({path: '/api/deepsearch/editor-save', methods: ['POST'], requestBody: 'buffered',
    fetch: handler('POST', async request => projectFiles.save(await readJson(request, EDITOR_MAX_BODY_BYTES), request.signal))});
  // Fixed sibling asset only: no URL/query/client path is used as a filesystem path.
  ctx.connection.fetch.register({path: '/api/deepsearch/editor-client.js', methods: ['GET'], requestBody: 'buffered', fetch: async request => {
    if (request.method !== 'GET') return json({error: 'GET required', code: 'METHOD_NOT_ALLOWED'}, 405, {Allow: 'GET'});
    try {
      request.signal.throwIfAborted();
      const source = await readFile(new URL('./editor-client.js', import.meta.url), {signal: request.signal});
      return new Response(source, {headers: {'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache'}});
    } catch (error) {
      if (request.signal.aborted || error?.name === 'AbortError') return json({error: 'Editor load cancelled', code: 'CANCELLED'}, 499);
      return json({error: 'Editor client unavailable', code: 'EDITOR_CLIENT_UNAVAILABLE'}, 503);
    }
  }});
  for (const asset of ['project-dialogs.js', 'project-gesture.js', 'sidebar-locate.js', 'settings-panel.js', 'sidebar-beam.js']) {
    ctx.connection.fetch.register({path: '/api/deepsearch/' + asset, methods: ['GET'], requestBody: 'buffered', fetch: async request => {
      if (request.method !== 'GET') return json({error: 'GET required', code: 'METHOD_NOT_ALLOWED'}, 405, {Allow: 'GET'});
      try {
        request.signal.throwIfAborted();
        const source = await readFile(new URL('./' + asset, import.meta.url), {signal: request.signal});
        return new Response(source, {headers: {'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache'}});
      } catch (error) {
        if (request.signal.aborted || error?.name === 'AbortError') return json({error: 'Project asset load cancelled', code: 'CANCELLED'}, 499);
        return json({error: 'Project asset unavailable', code: 'PROJECT_ASSET_UNAVAILABLE'}, 503);
      }
    }});
  }
  // Previews are fixed bundled samples, never paths supplied by the caller.
  for (const name of ['conversation', 'project-files', 'project-content', 'sidebar-unread', 'sidebar-locate', 'git-editor']) {
    const asset = 'settings-examples/' + name + '.png';
    ctx.connection.fetch.register({path: '/api/deepsearch/' + asset, methods: ['GET'], requestBody: 'buffered', fetch: async request => {
      if (request.method !== 'GET') return json({error: 'GET required', code: 'METHOD_NOT_ALLOWED'}, 405, {Allow: 'GET'});
      try {
        request.signal.throwIfAborted();
        const bytes = await readFile(new URL('./' + asset, import.meta.url), {signal: request.signal});
        return new Response(bytes, {headers: {'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache'}});
      } catch (error) {
        if (request.signal.aborted || error?.name === 'AbortError') return json({error: 'Preview load cancelled', code: 'CANCELLED'}, 499);
        return json({error: 'Preview unavailable', code: 'PREVIEW_UNAVAILABLE'}, 503);
      }
    }});
  }
  // Abort in-flight operations and discard cursor metadata on plugin unload.
  ctx.effect(() => () => {service.dispose(); projectJobs.dispose(); projectFiles.dispose(); projectGit.dispose(); projectSearch.dispose();});
}
