import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../sidebar-locate.js', import.meta.url), 'utf8');
const MARK = 'data-deepsearch-sidebar-locate-target';

// Minimal deterministic DOM/store/clock fixture; uses the actual installed adapter.
class Element {
  constructor(tag = 'div', attrs = {}, top = 0, height = 32) {
    this.tagName = tag.toUpperCase(); this.attrs = {...attrs}; this.children = [];
    this.top = top; this.clientHeight = height; this.scrollHeight = height;
    this.scrollTop = 0; this.overflowY = 'visible'; this.hidden = false;
    this.listeners = new Map(); this.value = ''; this.clicks = 0;
  }
  get isConnected() {return this.root || !!this.parentElement?.isConnected;}
  get nextElementSibling() {return this.parentElement?.children[this.parentElement.children.indexOf(this) + 1];}
  appendChild(node) {return this.insertBefore(node, undefined);}
  insertBefore(node, before) {
    node.remove(); node.parentElement = this;
    const i = this.children.indexOf(before); this.children.splice(i < 0 ? this.children.length : i, 0, node); return node;
  }
  remove() {if (this.parentElement) {const a = this.parentElement.children; a.splice(a.indexOf(this), 1); this.parentElement = undefined;}}
  contains(node) {return node === this || this.children.some(child => child.contains(node));}
  setAttribute(k, v) {this.attrs[k] = String(v);}
  getAttribute(k) {return this.attrs[k] ?? null;}
  removeAttribute(k) {delete this.attrs[k];}
  matches(selector) {
    const match = /^([a-z]+)?(?:\[([^=\]]+)(?:="([^"]+)")?\])?$/.exec(selector);
    if (!match) throw new Error('Unexpected selector ' + selector);
    const [,tag,key,value] = match;
    return (!tag || this.tagName === tag.toUpperCase()) && (!key || (key in this.attrs && (value === undefined || this.attrs[key] === value)));
  }
  querySelectorAll(selector) {return this.children.flatMap(n => [...(n.matches(selector) ? [n] : []), ...n.querySelectorAll(selector)]);}
  querySelector(selector) {return this.querySelectorAll(selector)[0];}
  getBoundingClientRect() {
    let top = this.top; for (let p = this.parentElement; p; p = p.parentElement) top -= p.scrollTop;
    return {top, bottom: top + this.clientHeight, height: this.clientHeight};
  }
  getClientRects() {return this.hidden ? [] : [this.getBoundingClientRect()];}
  addEventListener(name, fn) {if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(fn);}
  removeEventListener(name, fn) {this.listeners.get(name)?.delete(fn);}
  emit(name, event = {}) {for (const fn of [...(this.listeners.get(name) || [])]) fn({preventDefault(){}, stopPropagation(){}, ...event});}
  click() {this.clicks++; this.emit('click');}
}
function store(value) {
  const observers = new Set();
  return {getSnapshot: () => value, subscribe(fn) {observers.add(fn); return () => observers.delete(fn);},
    update(next = value) {value = next; for (const fn of [...observers]) fn();}};
}
function fixture({top = 530, reduced = false, collapsed = false, nested = false, flat = false, hidden = false} = {}) {
  let now = 0, sequence = 0;
  const jobs = new Map();
  const later = (fn, delay) => {const id = ++sequence; jobs.set(id, {fn, at:now+delay}); return id;};
  function tick(ms) {
    const end = now + ms;
    while (true) {
      const next = [...jobs].sort((a,b) => a[1].at-b[1].at || a[0]-b[0])[0];
      if (!next || next[1].at > end) break;
      const [id, job] = next; jobs.delete(id); now = job.at; job.fn();
    }
    now = end;
  }
  const document = new Element('document'); document.root = true;
  document.body = document.appendChild(new Element('body'));
  document.head = document.appendChild(new Element('head'));
  document.createElement = tag => new Element(tag); document.createElementNS = (_,tag) => new Element(tag);
  const region = document.body.appendChild(new Element()); region.scrollHeight = 1200; region.overflowY = 'auto';
  const header = region.appendChild(new Element('div', {'data-sidebar-workspace-header':''}));
  const search = header.appendChild(new Element());
  search.appendChild(new Element('input', {type:'text'}));
  search.appendChild(new Element('button', {'aria-expanded':'false'}));
  // Actual rc.5 geometry: hidden overflow on the verified list, max scroll 106.
  const list = region.appendChild(new Element('div', {'data-sidebar-list-area':''}, 262, 210));
  list.scrollHeight = 316; list.overflowY = 'hidden';
  const parent = nested ? list.appendChild(new Element('div', {}, 262, 210)) : list;
  if (nested) {parent.scrollHeight = 316; parent.overflowY = 'auto';}
  const folder = new Element('div', {'data-row-key':'workspace:w', role:'treeitem','aria-expanded':String(!collapsed)}, collapsed ? 480 : 270);
  if (!flat) parent.appendChild(folder);
  const row = new Element('div', {'data-row-key':'session:s', role:'treeitem'}, top); row.hidden = hidden;
  if (!collapsed) parent.appendChild(row);
  const sessions = store({byId:{s:{id:'s',retainedBy:{mainView:1}}}});
  const workspaces = store({phase:'ready',items:flat ? [] : [{workspaceId:'w',sessionIds:['s'],path:'/w'}]});
  const panel = store({activePanelId:null});
  folder.addEventListener('click', () => {folder.setAttribute('aria-expanded','true'); parent.appendChild(row); workspaces.update();});
  const window = {document, MutationObserver:class {observe(){} disconnect(){}},
    setTimeout:later, clearTimeout:id => jobs.delete(id), requestAnimationFrame:fn => later(() => fn(now), 10),
    performance:{now:() => now}, getComputedStyle:node => ({overflowY:node.overflowY}), matchMedia:() => ({matches:reduced})};
  runInNewContext(source, {window});
  const dispose = window.__DeepSearchSidebarLocate.install({ctx:{sessions:{list:sessions},workspaces:{list:workspaces},layout:{panelInfo:panel}}});
  const button = header.querySelector('[data-deepsearch-sidebar-locate="button"]'); assert.ok(button);
  return {button, row, folder, list, parent, region, tick, dispose, sessions, workspaces, document, mark:() => row.getAttribute(MARK)};
}

test('theme highlight uses unified 150/850/1000 fade while preserving row content', () => {
  assert.match(source, /animation:deepsearch-sidebar-locate-highlight 2000ms ease both/);
  assert.match(source, /7.5%\{/);
  assert.match(source, /50%\{/);
  assert.match(source, /color-mix\(in srgb,var\(--dsw-alias-state-business-primary\)/);
  assert.match(source, /box-shadow:inset 0 0 0 9999px/);
  assert.doesNotMatch(source, /background-color:color-mix/);
  assert.match(source, /@media\(prefers-reduced-motion:reduce\).*animation:none/);
});
test('rc.5 hidden-overflow seat scrolls offscreen row, then highlights and cleans up', () => {
  const f = fixture(); f.button.click();
  assert.equal(f.mark(), null); f.tick(200); assert.ok(f.list.scrollTop > 0 && f.list.scrollTop < 106);
  assert.equal(f.region.scrollTop, 0); assert.equal(f.mark(), null);
  f.tick(200); assert.equal(f.list.scrollTop, 106); assert.equal(f.mark(), 'halo');
  f.tick(1999); assert.equal(f.mark(), 'halo'); f.tick(1); assert.equal(f.mark(), null); f.dispose();
});
test('flat visible row highlights directly once, ignores store churn, and can replay', () => {
  const f = fixture({top:300,flat:true}); f.button.click(); assert.equal(f.mark(),'direct');
  f.tick(1000); f.sessions.update(); f.tick(0); assert.equal(f.list.scrollTop,0);
  f.tick(1000); assert.equal(f.mark(),null); f.button.click(); assert.equal(f.mark(),'direct');
  f.document.emit('wheel',{isTrusted:true}); assert.equal(f.mark(),null); f.dispose();
});
test('collapsed header scrolls before native click, waits for reveal then marks', () => {
  const f = fixture({collapsed:true,top:530}); f.button.click(); f.tick(390); assert.equal(f.folder.clicks,0);
  f.tick(10); assert.equal(f.folder.clicks,1); assert.equal(f.mark(),null);
  f.tick(249); assert.equal(f.mark(),null); f.tick(1); assert.equal(f.mark(),'direct');
  f.dispose(); assert.equal(f.mark(),null);
});
test('reduced motion scrolls immediately and uses static direct marker', () => {
  const f = fixture({reduced:true}); f.button.click(); assert.equal(f.list.scrollTop,106); assert.equal(f.mark(),'direct');
  f.tick(1500); assert.equal(f.mark(),null); f.dispose();
});
test('trusted user input and identity change prevent pending scroll completion', () => {
  for (const cancel of [f => f.document.emit('wheel',{isTrusted:true}), f => f.sessions.update({byId:{}}), f => f.dispose()]) {
    const f = fixture(); f.button.click(); f.tick(100); cancel(f); f.tick(0); const position = f.list.scrollTop;
    f.tick(2000); assert.equal(f.list.scrollTop,position); assert.equal(f.mark(),null); f.dispose();
  }
});
test('nested scrollable ancestors finish before a single halo', () => {
  const f = fixture({nested:true}); f.button.click(); f.tick(200);
  assert.ok(f.parent.scrollTop > 0); assert.ok(f.list.scrollTop > 0); assert.equal(f.mark(),null);
  f.tick(200); assert.equal(f.mark(),'halo'); assert.equal(f.region.scrollTop,0);
  f.tick(1999); assert.equal(f.mark(),'halo'); f.tick(1); assert.equal(f.mark(),null); f.dispose();
});
test('highlight continues past locator search deadline', () => {
  const f = fixture({top:300}); f.row.remove(); f.button.click(); f.tick(7500);
  f.list.appendChild(f.row); f.workspaces.update(); f.tick(0); assert.equal(f.mark(),'direct');
  f.tick(1999); assert.equal(f.mark(),'direct'); f.tick(1); assert.equal(f.mark(),null); f.dispose();
});
test('hidden session never receives marker', () => {
  const f = fixture({hidden:true}); f.button.click(); f.tick(2000); assert.equal(f.mark(),null); assert.equal(f.list.scrollTop,0); f.dispose();
});
