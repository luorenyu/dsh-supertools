/* Independent session beam decoration for DSH Desktop rc.5-compatible hosts. */
(function (global) {
  'use strict';
  if (global.__DeepSearchSidebarBeam?.install) return;

  const KEY = 'dsh-deepsearch.sidebar-beam.v1';
  const OWNER = 'data-deepsearch-sidebar-beam';
  const DEFAULTS = Object.freeze({
    enabled: false,
    composerEnabled: false,
    style: 'sweep',
    speed: 2.5,
    intensity: 0.7,
    runningColor: '#22d3ee',
    approvalColor: '#f59e0b',
    errorColor: '#ef4444',
    reducedMotion: false,
  });
  const STYLES = Object.freeze(['sweep', 'pulse', 'glow']);
  const STATUS = Object.freeze({
    running: 'running', active: 'running', in_progress: 'running', processing: 'running',
    approval: 'approval', awaiting_approval: 'approval', waiting_approval: 'approval',
    idle: 'idle', completed: 'completed', complete: 'completed', done: 'completed',
    error: 'error', failed: 'error', failure: 'error',
  });
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const clamp = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  const color = (value, fallback) => typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value) ? value.toLowerCase() : fallback;

  function normalizePrefs(value) {
    const input = isObject(value) ? value : {};
    return {
      enabled: input.enabled === true,
      composerEnabled: input.composerEnabled === true,
      style: STYLES.includes(input.style) ? input.style : DEFAULTS.style,
      speed: normalizeSpeed(input.speed),
      intensity: clamp(Number(input.intensity), 0, 1, DEFAULTS.intensity),
      runningColor: color(input.runningColor, DEFAULTS.runningColor),
      approvalColor: color(input.approvalColor, DEFAULTS.approvalColor),
      errorColor: color(input.errorColor, DEFAULTS.errorColor),
      reducedMotion: input.reducedMotion === true,
    };
  }

  function normalizeSpeed(value) {
    const numeric = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) return DEFAULTS.speed;
    return Math.round(clamp(numeric, 2, 12, DEFAULTS.speed) * 2) / 2;
  }

  function readPrefs(storage, key = KEY) {
    try {
      const raw = storage?.getItem(key);
      if (!raw || raw.length > 100000) return normalizePrefs();
      return normalizePrefs(JSON.parse(raw));
    } catch { return normalizePrefs(); }
  }

  function savePrefs(storage, value, key = KEY) {
    const prefs = normalizePrefs(value);
    try { storage?.setItem(key, JSON.stringify(prefs)); } catch {}
    return prefs;
  }

  function equalPrefs(a, b) {
    return Object.keys(DEFAULTS).every(key => a[key] === b[key]);
  }

  function createPreferenceStore(storage, key = KEY) {
    let state = readPrefs(storage, key);
    const listeners = new Set();
    const notify = () => { for (const listener of [...listeners]) listener(); };
    const commit = value => {
      const next = normalizePrefs(value);
      if (equalPrefs(state, next)) return state;
      state = next;
      savePrefs(storage, state, key);
      notify();
      return state;
    };
    return {
      getSnapshot: () => state,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      set(patch) { return commit({...state, ...(isObject(patch) ? patch : {})}); },
      reset() { return commit(DEFAULTS); },
      reload() { return commit(readPrefs(storage, key)); },
    };
  }

  // rc.5 dsh-client-ui-session publishes running from api-session/status,
  // backed by dsh-agent AgentStatus (driver active from wake through drain/close).
  // Native status snapshot: {running, pendingInteraction, completionUnread}.
  // Approval is explicit; completionUnread and list retention are never inferred as state.
  function statusOf(status, fallback) {
    if (isObject(status) && status.pendingInteraction?.kind === 'approval') return 'approval';
    if (isObject(status) && status.running === true) return 'running';
    if (isObject(status) && status.running === false) return null;
    if (fallback !== undefined) return statusOf(fallback);
    return null;
  }

  // Native sidebar tree.ts uses the loaded direct subagentCatalog and
  // status.running ?? list.byId[id].running. The beam extends that visual
  // aggregation through known descendant edges, including background rows.
  // Build from current snapshots only; neither loaded history nor retention is activity.
  function aggregateStatuses(states, list) {
    const byId = list?.byId || {};
    const parents = new Map();
    const ids = new Set(Object.keys(byId));
    const link = (child, parent) => {
      if (typeof child !== 'string' || !child || typeof parent !== 'string' || !parent || child === parent) return;
      if (!parents.has(child)) parents.set(child, new Set());
      parents.get(child).add(parent);
      ids.add(child); ids.add(parent);
    };
    for (const [parent, projection] of Object.entries(list?.projectionsBySession || {})) {
      const catalog = projection?.values?.subagentCatalog;
      if (!Array.isArray(catalog)) continue;
      for (const child of catalog) {
        if (child?.mode !== 'external') link(child?.id, parent);
      }
    }
    for (const [id, summary] of Object.entries(byId)) {
      // Native SessionSummary.parentId also describes ordinary forks; only
      // explicit subagent origin establishes a descendant relationship.
      if (summary?.origin === 'subagent') link(id, summary.parentId);
    }
    for (const id of states?.keys?.() || []) ids.add(id);
    const result = new Map();
    // Highest precedence is approval, then running. Propagate each explicit
    // activity up the known graph; result ranking also terminates cycles.
    function propagate(id, status) {
      const pending = [id];
      while (pending.length) {
        const next = pending.pop();
        const previous = result.get(next);
        if (previous === 'approval' || previous === status) continue;
        result.set(next, status);
        for (const parent of parents.get(next) || []) pending.push(parent);
      }
    }
    for (const id of ids) {
      const status = statusOf(states?.get?.(id), {running: byId[id]?.running});
      if (status) propagate(id, status);
    }
    return result;
  }

  function colorFor(status, prefs) {
    return status === 'running' ? prefs.runningColor : status === 'approval' ? prefs.approvalColor : prefs.errorColor;
  }

  function preview({prefs, status = 'running', paused = false, location = 'sidebar'} = {}) {
    const normalized = normalizePrefs(prefs);
    const normalizedStatus = STATUS[typeof status === 'string' ? status.trim().toLowerCase() : ''] || null;
    const enabled = location === 'composer' ? normalized.composerEnabled : normalized.enabled;
    const visible = enabled && (normalizedStatus === 'running' || normalizedStatus === 'approval' || normalizedStatus === 'error');
    const motionOff = normalized.reducedMotion || normalizedStatus === 'error';
    const className = visible ? 'ds-sidebar-beam ds-sidebar-beam--' + normalized.style + ' ds-sidebar-beam--' + normalizedStatus + (paused ? ' ds-sidebar-beam--paused' : '') + (motionOff ? ' ds-sidebar-beam--reduced-motion' : '') : '';
    return {
      prefs: normalized, status: normalizedStatus, hidden: !visible, paused: !!paused,
      [OWNER]: visible ? normalizedStatus : '', className,
      style: visible ? {
        '--ds-sidebar-beam-color': colorFor(normalizedStatus, normalized),
        '--ds-sidebar-beam-intensity': String(normalized.intensity),
        '--ds-sidebar-beam-speed': String(normalized.speed) + 's',
      } : {},
      'aria-hidden': true,
    };
  }

  const scope = '[' + OWNER + '].ds-sidebar-beam';
  const sweep = scope + ' .ds-sidebar-beam__sweep';
  const core = scope + ' .ds-sidebar-beam__core';
  const halo = scope + ' .ds-sidebar-beam__glow';
  const still = [sweep + '{display:none;animation:none!important;}', core + '{animation:none!important;opacity:.85;}', halo + '{animation:none!important;opacity:.48;}'];
  const css = [
    scope + '{box-sizing:border-box;display:block;position:absolute;inset:0;z-index:1;border-radius:inherit;pointer-events:none;color:var(--ds-sidebar-beam-color);opacity:var(--ds-sidebar-beam-intensity);overflow:visible;transition:opacity 180ms ease;}',
    scope + ' > svg{display:block;position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;}',
    scope + ' path{fill:none;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;}',
    halo + '{opacity:.65;filter:blur(2.5px);}',
    core + '{opacity:.9;}',
    scope + '--glow .ds-sidebar-beam__glow{opacity:.8;}',
    sweep + '{display:none;}',
    scope + '--sweep .ds-sidebar-beam__sweep{display:inline;animation:ds-sidebar-beam-dash var(--ds-sidebar-beam-speed) linear infinite;}',
    scope + '--sweep .ds-sidebar-beam__core{opacity:.16;}',
    scope + '--sweep .ds-sidebar-beam__glow{opacity:.12;}',
    scope + '--pulse .ds-sidebar-beam__core,' + scope + '--pulse .ds-sidebar-beam__glow{animation:ds-sidebar-beam-pulse var(--ds-sidebar-beam-speed) ease-in-out infinite;}',
    scope + '--paused path{animation-play-state:paused!important;}',
    scope + '--stopping{opacity:0!important;}',
    scope + '--reduced-motion{transition:none!important;}',
    // Motion-off is a static full outline, not a frozen bright dot.
    ...still.map(rule => rule.replace(scope, scope + '--reduced-motion')),
    '@keyframes ds-sidebar-beam-dash{from{stroke-dashoffset:var(--ds-beam-length)}to{stroke-dashoffset:calc(var(--ds-beam-length) - 100px)}}',
    '@keyframes ds-sidebar-beam-pulse{0%,100%{opacity:.30}50%{opacity:1}}',
    '@media(prefers-reduced-motion:reduce){' + scope + '{transition:none!important;}' + still.map(rule => rule.replace(scope, scope + '.ds-sidebar-beam')).join('') + '}',
    '@media(forced-colors:active){' + scope + '{forced-color-adjust:none;outline:1px solid CanvasText;outline-offset:-1px;}' + scope + ' > svg{display:none;}}',
  ].join('');

  // CSS scales all four outer radii together when neighbouring corners overlap.
  function fitRadii(radii, width, height) {
    const [tl,tr,br,bl] = radii;
    const factor = Math.min(1, width / (tl[0] + tr[0] || 1), width / (bl[0] + br[0] || 1),
      height / (tl[1] + bl[1] || 1), height / (tr[1] + br[1] || 1));
    return radii.map(([x,y]) => [x * factor,y * factor]);
  }

  // SVG elliptical arcs (not quadratic approximations) trace the actual rounded rectangle.
  // Numeric radius remains supported for the standalone helper, as a path-centre radius.
  function roundedPerimeterPath(width, height, radius, inset = 1.75) {
    const w = Math.max(2, Number(width) || 2), h = Math.max(2, Number(height) || 2);
    const i = clamp(Number(inset), 0, Math.min(w,h) / 2 - .5, 1.75);
    const [top,right,bottom,left] = Array.isArray(inset) ? inset : [i,i,i,i];
    const x0=left, y0=top, x1=w-right, y1=h-bottom;
    const r = Math.max(0, Number(radius) || 0);
    const corners = Array.isArray(radius) ? radius : Array.from({length:4}, () => [r,r]);
    const [tl,tr,br,bl] = fitRadii(corners, x1-x0, y1-y0).map(([x,y]) => x && y ? [x,y] : [0,0]);
    const arc = ([rx,ry], x,y) => rx && ry ? ' A '+rx+' '+ry+' 0 0 1 '+x+' '+y : ' L '+x+' '+y;
    return 'M '+(x0+tl[0])+' '+y0+' H '+(x1-tr[0])+arc(tr,x1,y0+tr[1]) +
      ' V '+(y1-br[1])+arc(br,x1-br[0],y1)+' H '+(x0+bl[0])+arc(bl,x0,y1-bl[1]) +
      ' V '+(y0+tl[1])+arc(tl,x0+tl[0],y0)+' Z';
  }

  function borderGeometry(mark, window, width, height) {
    const host = mark.parentElement;
    const style = window.getComputedStyle?.(host || mark) || {};
    const borders = ['Top','Right','Bottom','Left'].map(side => parseFloat(style['border'+side+'Width']) || 0);
    const [top,right,bottom,left] = host ? borders : [0,0,0,0];
    // An absolutely positioned inset:0 mark covers the host padding box.
    const w = width + left + right, h = height + top + bottom;
    const resolve = (value, size) => Math.max(0, (parseFloat(value) || 0) * (value?.endsWith('%') ? size / 100 : 1));
    const radii = ['TopLeft','TopRight','BottomRight','BottomLeft'].map(corner => {
      const [x,y=x] = (style['border'+corner+'Radius'] || '0').trim().split(/\s+/u);
      return [resolve(x,w),resolve(y,h)];
    });
    // Native composer uses a zero-width border and an inset elevation hairline;
    // trace its half-pixel center, or each genuine CSS border's centerline.
    const inset = [top,right,bottom,left].map(border => border > 0 ? -border / 2 : .5);
    const fromOuter = [top,right,bottom,left].map((border,index) => border + inset[index]);
    return {inset, radius: fitRadii(radii,w,h).map(([x,y],index) => [
      Math.max(0,x-fromOuter[index===0||index===3?3:1]),
      Math.max(0,y-fromOuter[index<2?0:2])])};
  }

  function svgNode(document, name) {
    return document.createElementNS?.('http://www.w3.org/2000/svg', name);
  }

  // All nested dashes end at the same moving point. Their shorter, brighter
  // overlapping strokes produce a perimeter-relative gradient at every phase,
  // including across the closed path seam; no bounding-box gradient or second clock.
  function mountBeam(mark, view, {document = global.document, window = global} = {}) {
    if (!mark || !document?.createElementNS) return {update() {}, dispose() {}};
    const svg = svgNode(document, 'svg');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    const paths = [];
    const addPath = (cls, width, stroke = 'currentColor') => {
      const path = svgNode(document, 'path');
      path.setAttribute('class',cls);
      path.setAttribute('pathLength','100');
      path.setAttribute('stroke',stroke);
      path.setAttribute('stroke-width',width);
      paths.push(path); svg.appendChild(path); return path;
    };
    addPath('ds-sidebar-beam__glow','4.5');
    addPath('ds-sidebar-beam__core','1.4');
    const tail = (length, opacity, width, blur, stroke) => {
      const p = addPath('ds-sidebar-beam__sweep',width,stroke);
      p.setAttribute('stroke-dasharray',length+' '+(100-length));
      p.style.setProperty('--ds-beam-length',length+'px');
      p.setAttribute('opacity',opacity);
      if (blur) p.style.setProperty('filter','blur('+blur+'px)');
    };
    tail(21,.26,5,2.5);
    for (let n=0;n<12;n++) tail(20-n*1.45,.08+n*.014,2.35,0);
    tail(2.6,.75,2.6,0);
    tail(1.1,.85,2.6,0,'color-mix(in srgb, currentColor 45%, white)');
    mark.appendChild(svg);
    let signature, disposed=false, stopping=false, stopTimer, stopListener;
    const finishStop = done => {
      if (stopTimer !== undefined) { window.clearTimeout?.(stopTimer); stopTimer = undefined; }
      if (stopListener) { mark.removeEventListener?.('transitionend', stopListener); stopListener = undefined; }
      if (!stopping) return;
      stopping = false; done?.();
    };
    const stop = done => {
      if (disposed) { done?.(); return; }
      if (stopping) return;
      if (mark.className?.includes('ds-sidebar-beam--reduced-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { done?.(); return; }
      stopping = true;
      mark.className = (mark.className || '') + ' ds-sidebar-beam--stopping';
      if (!mark.addEventListener) { finishStop(done); return; }
      stopListener = event => { if ((!event.target || event.target === mark) && event.propertyName === 'opacity') finishStop(done); };
      mark.addEventListener('transitionend', stopListener);
      stopTimer = window.setTimeout?.(() => finishStop(done), 240);
    };
    const resume = () => {
      if (!stopping) return;
      if (stopTimer !== undefined) { window.clearTimeout?.(stopTimer); stopTimer = undefined; }
      if (stopListener) { mark.removeEventListener?.('transitionend', stopListener); stopListener = undefined; }
      stopping = false;
    };
    const update = () => {
      if (disposed) return;
      const box = mark.getBoundingClientRect?.() || {width:mark.clientWidth || 2,height:mark.clientHeight || 2};
      if (!box.width || !box.height) return;
      const width=Math.max(2,box.width), height=Math.max(2,box.height);
      const {radius,inset}=borderGeometry(mark,window,width,height);
      const d=roundedPerimeterPath(width,height,radius,inset);
      const next=width+' '+height+' '+d;
      if (signature===next) return;
      signature=next;
      svg.setAttribute('viewBox','0 0 '+width+' '+height);
      for (const path of paths) path.setAttribute('d',d);
    };
    update();
    const observer = window.ResizeObserver ? new window.ResizeObserver(update) : null;
    observer?.observe(mark);
    // Radius can change without a size change (e.g. selected/hovered row classes).
    const hostObserver = mark.parentElement && window.MutationObserver ? new window.MutationObserver(update) : null;
    hostObserver?.observe(mark.parentElement,{attributes:true,attributeFilter:['class','style']});
    const themeObserver = document.documentElement && window.MutationObserver ? new window.MutationObserver(update) : null;
    for (let ancestor = mark.parentElement?.parentElement; ancestor; ancestor=ancestor.parentElement) {
      themeObserver?.observe(ancestor,{attributes:true});
    }
    if (document.documentElement) themeObserver?.observe(document.documentElement,{attributes:true});
    return {update, stop, resume, dispose() { if (disposed) return; resume(); disposed=true; observer?.disconnect(); hostObserver?.disconnect(); themeObserver?.disconnect(); svg.remove(); }};
  }

  function renderBeam(mark, view, options) {
    if (!mark) return;
    if (!view || view.hidden) {
      const renderer = mark.__dsBeamRenderer;
      const cleanup = () => { renderer?.dispose(); mark.__dsBeamRenderer = undefined; mark.className = ''; mark.removeAttribute?.(OWNER); mark.style?.removeProperty?.('opacity'); };
      if (renderer?.stop) renderer.stop(cleanup);
      else cleanup();
      return;
    }
    mark.__dsBeamRenderer?.resume?.();
    mark.className = view.className;
    mark.setAttribute?.(OWNER,view.status);
    mark.setAttribute?.('aria-hidden','true');
    for (const [key, value] of Object.entries(view.style || {})) mark.style?.setProperty?.(key, value);
    if (!mark.__dsBeamRenderer) mark.__dsBeamRenderer = mountBeam(mark, view, options);
    else mark.__dsBeamRenderer.update(view);
  }

  let installed;
  // rc.5 semantic anchors; no hashed classes or hover-gated trailing slots.
  const TARGET = 'data-deepsearch-beam-target';
  const ROW = '[data-sidebar-list-area] [role="treeitem"][data-row-key^="session:"]';
  const CARD = '[data-composer-seat][data-conversation-region="composer"] [data-composer-card]';
  const CHAT = '[data-conversation-content][data-conversation-session][data-conversation-region="chat"]';
  function install({ctx, store, storage, document = global.document, window = global} = {}) {
    installed?.();
    const statusSource = ctx?.uiSession?.sessionStatus;
    const listSource = ctx?.sessions?.list;
    if (!statusSource?.getSnapshot || !statusSource?.subscribe || !document?.body || !document.querySelectorAll || !window.MutationObserver) return () => {};
    const prefsStore = store || createPreferenceStore(storage ?? (() => { try { return window.localStorage; } catch { return undefined; } })());
    const style = document.createElement('style');
    style.setAttribute(OWNER, 'style');
    style.textContent = css + '[' + TARGET + '="relative"]{position:relative;}';
    (document.head || document.body).appendChild(style);
    const mounted = new Map();
    let disposed = false, timer;
    function remove(target, entry, immediate = false) {
      if (mounted.get(target) !== entry) return;
      const cleanup = () => {
        if (mounted.get(target) !== entry) return;
        mounted.delete(target); entry.mark.__dsBeamRenderer?.dispose();
        entry.mark.__dsBeamRenderer = undefined; entry.mark.remove(); target.removeAttribute(TARGET);
      };
      if (immediate || !entry.mark.__dsBeamRenderer?.stop) cleanup();
      else { entry.signature = undefined; entry.mark.__dsBeamRenderer.stop(cleanup); }
    }
    function reconcile() {
      if (disposed) return;
      const prefs = prefsStore.getSnapshot();
      const states = aggregateStatuses(statusSource.getSnapshot(), listSource?.getSnapshot?.());
      const desired = new Map(), identities = new Map();
      function add(target, id, location) {
        identities.set(target,id);
        if (!id) return;
        const view = preview({prefs, status:states.get(id) ?? null, paused:document.visibilityState === 'hidden', location});
        if (!view.hidden) desired.set(target, {...view, id});
      }
      for (const row of document.querySelectorAll(ROW)) add(row, row.getAttribute('data-row-key')?.slice(8), 'sidebar');
      for (const card of document.querySelectorAll(CARD)) add(card, card.closest(CHAT)?.getAttribute('data-conversation-session'), 'composer');
      for (const [target, entry] of mounted) {
        if (entry.mark.parentElement !== target || target.isConnected === false || (!identities.has(target) || identities.get(target) !== entry.id)) remove(target, entry, true);
        else if (!desired.has(target)) remove(target, entry);
      }
      for (const [target, view] of desired) {
        let entry = mounted.get(target);
        if (!entry) {
          const mark = document.createElement('span');
          mark.setAttribute('aria-hidden', 'true');
          mark.setAttribute(OWNER, view.status);
          target.setAttribute(TARGET, window.getComputedStyle(target).position === 'static' ? 'relative' : 'native');
          target.appendChild(mark);
          entry = {mark, id:view.id}; mounted.set(target, entry);
        }
        const signature = JSON.stringify([view.className, view.style]);
        if (signature === entry.signature) continue;
        entry.signature = signature;
        entry.mark.setAttribute(OWNER, view.status);
        renderBeam(entry.mark, view, {document,window});
      }
    }
    function schedule() {
      if (!disposed && timer === undefined) timer = window.setTimeout(() => {timer = undefined; reconcile();}, 0);
    }
    // Only structural/identity changes, not streaming text or animation frames.
    const observer = new window.MutationObserver(records => {
      const anchors = ROW + ',' + CARD + ',' + CHAT;
      if (records.some(record => record.type === 'attributes' ||
        (mounted.has(record.target) && mounted.get(record.target).mark.parentElement !== record.target) ||
        [...(record.addedNodes || []), ...(record.removedNodes || [])].some(node => node.nodeType === 1 && !node.hasAttribute(OWNER) && (node.matches(anchors) || node.querySelector(anchors))))) schedule();
    });
    observer.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:['data-row-key','data-conversation-session','data-content-phase','data-composer-card','data-sidebar-list-area','data-composer-seat','data-conversation-region','data-conversation-content']});
    const stops = [prefsStore.subscribe(reconcile), statusSource.subscribe(schedule)];
    if (listSource?.subscribe && listSource?.getSnapshot) stops.push(listSource.subscribe(schedule));
    document.addEventListener('visibilitychange', reconcile);
    window.addEventListener?.('resize', schedule);
    const dispose = () => {
      if (disposed) return; disposed = true;
      window.clearTimeout(timer); observer.disconnect();
      for (const stop of stops) stop();
      document.removeEventListener('visibilitychange', reconcile);
      window.removeEventListener?.('resize', schedule);
      for (const [target,entry] of mounted) remove(target,entry,true);
      style.remove(); if (installed === dispose) installed = undefined;
    };
    installed = dispose; reconcile(); return dispose;
  }

  const api = {install, normalizePrefs, normalizeSpeed, readPrefs, savePrefs, createPreferenceStore, statusOf, aggregateStatuses, preview, roundedPerimeterPath, mountBeam, renderBeam, css, defaults: DEFAULTS};
  global.__DeepSearchSidebarBeam = api;
})(window);
