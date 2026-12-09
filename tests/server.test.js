import test from 'node:test';
import assert from 'node:assert/strict';
import {apply, inject, readJson, MAX_BODY_BYTES} from '../host.js';

function host() {
  const routes = new Map(), cleanup = [], counts = {reads: 0};
  const ctx = {
    connection: {fetch: {register(route) {routes.set(route.path, route); return () => routes.delete(route.path);}}},
    effect(fn) {cleanup.push(fn());},
    sessionQuery: {async listSessions() {counts.reads++; return [];}, async readTitleSnapshots() {return [];}},
    sessionController: {async list() {return {items: []};}},
    workspaceController: {follow() {return {async next() {return {value: {type: 'baseline', value: {items: [], archivedSessionIds: []}}};}, async return() {return {done: true};}};}},
  };
  apply(ctx); return {routes, cleanup, counts, ctx};
}
const request = (body, headers = {}, extra = {}) => new Request('http://localhost/api/deepsearch/search', {
  method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: typeof body === 'string' ? body : JSON.stringify(body), ...extra,
});

test('injects public services and registers owner-gated fetch API, no raw listener', async () => {
  assert.deepEqual(inject, ['sessionQuery', 'sessionController', 'workspaceController', 'connection', 'sessions']);
  const {routes, cleanup} = host();
  // Missing requestBody falls into the host's streaming branch, invalid for GET.
  for (const route of routes.values()) assert.equal(route.requestBody, 'buffered', route.path);
  const search = routes.get('/api/deepsearch/search');
  assert.deepEqual(search.methods, ['POST']); assert.equal(search.requestBody, 'buffered');
  const response = await search.fetch(request({query: '中文'}));
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(await response.json(), {items: [], cursor: null, scanned: 0, totalSessions: 0, warnings: [], workspaces: []});
  const catalog = routes.get('/api/deepsearch/catalog');
  assert.deepEqual(catalog.methods, ['GET']);
  assert.deepEqual(await (await catalog.fetch(new Request('http://localhost/api/deepsearch/catalog'))).json(), {workspaces: [], sessions: []});
  cleanup.forEach(fn => fn());
  assert.equal((await search.fetch(request({query: 'x'}))).status, 499);
});

test('bundled example images are fixed GET assets with correct MIME and cancellation', async () => {
  const {routes, cleanup} = host();
  try {
    const prefix = '/api/deepsearch/settings-examples/';
    const names = ['conversation', 'project-files', 'project-content', 'sidebar-unread', 'sidebar-locate', 'git-editor'];
    assert.deepEqual([...routes.keys()].filter(path => path.startsWith(prefix)).sort(), names.map(name => prefix + name + '.png').sort());
    for (const name of names) {
      const path = prefix + name + '.png', route = routes.get(path), url = 'http://localhost' + path;
      assert.deepEqual(route.methods, ['GET']);
      const response = await route.fetch(new Request(url));
      assert.equal(response.status, 200, name);
      assert.equal(response.headers.get('content-type'), 'image/png');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const image = new Uint8Array(await response.arrayBuffer());
      assert.deepEqual([...image.slice(0,8)], [137,80,78,71,13,10,26,10]);
      assert.equal((await route.fetch(new Request(url, {method:'POST'}))).status, 405);
      const controller = new AbortController(); controller.abort();
      assert.equal((await route.fetch(new Request(url, {signal:controller.signal}))).status, 499);
    }
  } finally {cleanup.forEach(fn => fn());}
});

test('rejects unsupported methods, MIME, malformed JSON, unknown fields and invalid parameters', async () => {
  const {routes, counts} = host(); const fetch = routes.get('/api/deepsearch/search').fetch;
  const cases = [[new Request('http://localhost/api/deepsearch/search'), 405],
    [request('{}', {'content-type': 'text/plain'}), 415], [request('{'), 400],
    [request({query: ''}), 400], [request({query: 'x', includeArchived: 'false'}), 400], [request({query: 'x', injected: 1}), 400]];
  for (const [req, status] of cases) {
    const response = await fetch(req); assert.equal(response.status, status); assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(counts.reads, 0);
});

test('JSON cap enforces declared and actual UTF-8 bytes before history reads', async () => {
  const {routes, counts} = host(); const fetch = routes.get('/api/deepsearch/search').fetch;
  for (const req of [request('{}', {'content-length': String(MAX_BODY_BYTES + 1)}), request('{}', {'content-length': '-1'}),
    request({query: '中'.repeat(6000)})]) assert.equal((await fetch(req)).status, 413);
  assert.equal(counts.reads, 0);
  await assert.rejects(readJson(new Request('http://localhost/api/deepsearch/search', {method: 'POST', headers: {'content-type': 'application/json'}, body: new Uint8Array([255])})), /Invalid JSON/);
});

test('request.signal cancellation is explicit and service failures do not leak private errors', async () => {
  const {routes, ctx} = host(); const fetch = routes.get('/api/deepsearch/search').fetch;
  const controller = new AbortController(); controller.abort();
  const cancelled = await fetch(request({query: 'x'}, {}, {signal: controller.signal})); assert.equal(cancelled.status, 499);
  assert.equal((await cancelled.json()).code, 'CANCELLED');
  ctx.sessionQuery.listSessions = async () => {throw new Error('/private/config credential');};
  const failed = await fetch(request({query: 'x'})); assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes('/private'));
});

test('missing archive metadata fails closed instead of reporting a clean empty search', async () => {
  const {routes, ctx} = host();
  ctx.workspaceController.follow = () => ({async next() {return {value: {type: 'baseline', value: {items: []}}};}});
  const search = routes.get('/api/deepsearch/search');
  const response = await search.fetch(request({query: '中文'}));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'CATALOG_UNAVAILABLE');
});

test('optional title snapshots and iterator return are not required for catalog', async () => {
  const {routes, ctx} = host();
  delete ctx.sessionQuery.readTitleSnapshots;
  ctx.sessionQuery.listSessions = async () => [{header: {id: 's1'}}, {header: {id: 'archived'}}];
  ctx.workspaceController.follow = () => ({async next() {return {value: {type: 'baseline', value: {items: [], archivedSessionIds: ['archived']}}};}});
  const catalog = routes.get('/api/deepsearch/catalog');
  const response = await catalog.fetch(new Request('http://localhost/api/deepsearch/catalog'));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).sessions, [{id: 's1', title: '', archived: false, updatedAt: 0}]);
});
