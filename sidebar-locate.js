/* Local-only bounded DOM adapter, native markup verified in DSH 0.2.2-rc.3
 * WorkspaceBrowser.tsx / Rows.tsx. Never navigates or opens a session. */
(function (global) {
  'use strict';
  if (global.__DeepSearchSidebarLocate?.install) return;
  let installed;
  const OWNER = 'data-deepsearch-sidebar-locate';
  const HEADER = '[data-sidebar-workspace-header]';
  const LIST = '[data-sidebar-list-area]';
  const INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'input'];
  const FAILURE = '无法定位当前会话：它可能被搜索或筛选隐藏，请调整侧栏条件后重试（不会自动清除筛选）。';
  const visible = node => !!node?.isConnected && node.getClientRects().length > 0;
  const all = (node, selector) => Array.from(node.querySelectorAll(selector));
  // Native folderPath semantics: case sensitive, POSIX backslashes are literal.
  const folderPath = path => (/^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\')
    ? path.replace(/\\/g, '/') : path).replace(/\/+$/, '');

  function install({ctx, React, icons} = {}) {
    // No React root is needed for this isolated compatibility seat. Target SVG is custom.
    void React; void icons;
    installed?.();
    const document = global.document;
    const sources = [ctx?.sessions?.list, ctx?.workspaces?.list, ctx?.layout?.panelInfo];
    if (!document?.body || !document.querySelectorAll || !global.MutationObserver ||
        sources.some(source => !source?.getSnapshot || !source?.subscribe)) return () => {};
    let disposed = false, seat, mountTimer, lifecycle, cancelAction;
    const style = document.createElement('style');
    style.setAttribute(OWNER, 'style');
    style.textContent = '[data-deepsearch-sidebar-locate="button"]{width:28px;height:28px;flex:none;margin-left:auto;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:var(--dsw-radius-sm,4px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}' +
      '[data-sidebar-workspace-header]>[data-deepsearch-sidebar-locate="button"]+div{margin-left:0}' +
      '[data-sidebar-workspace-header]>[data-deepsearch-sidebar-locate="button"]+div:has(button[aria-expanded="false"]){min-width:28px}' +
      '[data-sidebar-workspace-header]:has(>[data-deepsearch-sidebar-locate="button"]+div button[aria-expanded="false"])>span{flex-shrink:1}' +
      '[data-sidebar-workspace-header]>[data-deepsearch-sidebar-locate="button"]:has(+div button[aria-expanded="true"]){margin-right:4px}' +
      '@media(hover:hover){[data-deepsearch-sidebar-locate="button"]:hover{background:var(--dsw-alias-interactive-bg-hover)}}' +
      '[data-deepsearch-sidebar-locate="button"]:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}' +
      '[data-deepsearch-sidebar-locate="status"]{position:relative;display:block;padding:4px 8px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}' +
      '[data-deepsearch-sidebar-locate-target="direct"],[data-deepsearch-sidebar-locate-target="halo"]{box-shadow:inset 0 0 0 9999px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent),0 0 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent);animation:deepsearch-sidebar-locate-highlight 2000ms ease both}' +
      '@keyframes deepsearch-sidebar-locate-highlight{0%{box-shadow:inset 0 0 0 9999px transparent,0 0 0 transparent}7.5%{box-shadow:inset 0 0 0 9999px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent),0 0 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent)}50%{box-shadow:inset 0 0 0 9999px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent),0 0 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent)}100%{box-shadow:inset 0 0 0 9999px transparent,0 0 0 transparent}}' +
      '@media(prefers-reduced-motion:reduce){[data-deepsearch-sidebar-locate-target="direct"],[data-deepsearch-sidebar-locate-target="halo"]{animation:none}}';
    (document.head || document.body).appendChild(style);

    function structure() {
      const matches = all(document, HEADER).map(header => {
        // Wide native header: label span, search-slot div (text input + expanded
        // search button), header-actions div. Never use hashed CSS or localized labels.
        const searches = Array.from(header.children).filter(child => child.tagName === 'DIV' &&
          child.querySelector('input[type="text"]') && child.querySelector('button[aria-expanded]'));
        const region = header.parentElement;
        const lists = region ? Array.from(region.children).filter(child => child.matches(LIST)) : [];
        return searches.length === 1 && lists.length === 1
          ? {header, search: searches[0], region, list: lists[0]} : undefined;
      }).filter(Boolean);
      return matches.length === 1 ? matches[0] : undefined;
    }
    function status(text) {
      if (!seat) return;
      if (!text) {seat.status?.remove(); seat.status = undefined; return;}
      if (!seat.status) {
        seat.status = document.createElement('div');
        seat.status.setAttribute(OWNER, 'status');
        seat.status.setAttribute('role', 'status');
        seat.status.setAttribute('aria-live', 'polite');
        seat.region.insertBefore(seat.status, seat.list);
      }
      if (seat.status.textContent !== text) seat.status.textContent = text;
    }
    function unmount() {
      cancelAction?.();
      if (!seat) return;
      seat.button.removeEventListener('click', begin);
      seat.button.remove(); seat.status?.remove(); seat = undefined;
    }
    function mount() {
      mountTimer = undefined;
      if (disposed) return;
      const next = structure();
      if (seat && next?.header === seat.header && next.search === seat.search && next.list === seat.list &&
          seat.button.parentElement === next.header && seat.button.nextElementSibling === next.search) return;
      unmount();
      if (!next) return;
      // Clean only this adapter's marked buttons, never native header controls.
      for (const node of all(document, '[' + OWNER + '="button"]')) node.remove();
      const button = document.createElement('button');
      button.type = 'button'; button.setAttribute('type', 'button');
      button.setAttribute(OWNER, 'button');
      button.setAttribute('aria-label', '定位当前会话'); button.title = '定位当前会话';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const [key, value] of Object.entries({width:'16', height:'16', viewBox:'0 0 16 16', fill:'none', stroke:'currentColor', 'stroke-width':'1', 'aria-hidden':'true', focusable:'false'})) svg.setAttribute(key, value);
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      for (const [key, value] of Object.entries({cx:'8', cy:'8', r:'4.5'})) circle.setAttribute(key, value);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M8 1v4M8 11v4M1 8h4M11 8h4');
      svg.appendChild(circle); svg.appendChild(path); button.appendChild(svg);
      seat = {...next, button};
      button.addEventListener('click', begin); next.header.insertBefore(button, next.search);
    }
    function scheduleMount() {
      if (!disposed && mountTimer === undefined) mountTimer = global.setTimeout(mount, 0);
    }
    function identity() {
      const sessions = sources[0].getSnapshot();
      const mains = Object.values(sessions.byId || {}).filter(row => (row.retainedBy?.mainView || 0) > 0);
      if (mains.length !== 1 || mains[0].origin === 'subagent' || sources[2].getSnapshot().activePanelId !== null) return;
      const workspace = sources[1].getSnapshot();
      if (workspace.phase !== 'ready' || !Array.isArray(workspace.items)) return;
      const owners = workspace.items.filter(row => row.sessionIds?.includes(mains[0].id));
      if (owners.length > 1) return;
      return {id:mains[0].id, target:owners[0], items:workspace.items, key:owners[0]?.workspaceId ?? ''};
    }
    function begin(event) {
      event?.preventDefault(); event?.stopPropagation();
      cancelAction?.(); status('');
      let initial;
      try {initial = identity();} catch {status(FAILURE); return;}
      if (!initial || !seat) {status('无法定位：请先选择唯一的主会话，并关闭当前功能面板。'); return;}
      const activeSeat = seat;
      let stopped = false, timer, deadline, observer, motionTimer;
      const subscriptions = [], expanded = new Set(), overflowSeen = new Set();
      let motionTarget;
      const reducedMotion = () => global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
      function clearMotionTarget() {
        motionTarget?.removeAttribute(OWNER + '-target'); motionTarget = undefined;
      }
      function markMotionTarget(row, mode) {
        clearMotionTarget();
        if (!row) return;
        motionTarget = row; row.setAttribute(OWNER + '-target', mode);
      }
      function stop(message) {
        if (stopped) return;
        stopped = true; global.clearTimeout(timer); global.clearTimeout(deadline); global.clearTimeout(motionTimer); observer?.disconnect();
        clearMotionTarget();
        for (const dispose of subscriptions.splice(0)) dispose();
        for (const name of INPUT_EVENTS) document.removeEventListener(name, interrupt, true);
        document.removeEventListener('selectionchange', selectionChanged, true);
        if (cancelAction === cancel) cancelAction = undefined;
        if (message && seat === activeSeat) status(message);
      }
      const cancel = () => stop();
      cancelAction = cancel;
      const interrupt = input => {if (input.isTrusted) stop();};
      const selectionChanged = () => stop();
      function schedule() {if (!stopped && timer === undefined) timer = global.setTimeout(check, 0);}
      function exactAny(key, role) {
        const rows = all(activeSeat.list, '[data-row-key]').filter(row =>
          row.getAttribute('data-row-key') === key && (!role || row.getAttribute('role') === role));
        return rows.length === 1 ? rows[0] : undefined;
      }
      function exact(key, role) {
        const row = exactAny(key, role);
        return visible(row) ? row : undefined;
      }
      function scrollable(parent) {
        return parent.scrollHeight > parent.clientHeight &&
          (parent === activeSeat.list || /^(auto|scroll)$/.test(global.getComputedStyle(parent).overflowY || ''));
      }
      function viewport(node) {
        if (!visible(node)) return false;
        const item = node.getBoundingClientRect();
        for (let parent = node.parentElement; parent && activeSeat.list.contains(parent); parent = parent.parentElement) {
          if (scrollable(parent)) {
            const bounds = parent.getBoundingClientRect();
            if (item.top < bounds.top || item.bottom > bounds.bottom) return false;
          }
        }
        return true;
      }
      function animateScroll(node, top, duration, done) {
        const start = node.scrollTop, distance = top - start;
        if (!distance || reducedMotion() || typeof global.requestAnimationFrame !== 'function') {
          node.scrollTop = top; done?.(); return;
        }
        const began = global.performance?.now?.() ?? Date.now();
        const frame = now => {
          if (stopped) return;
          const progress = Math.min(1, (now - began) / duration);
          node.scrollTop = start + distance * (1 - Math.pow(1 - progress, 3));
          if (progress < 1) global.requestAnimationFrame(frame); else done?.();
        };
        global.requestAnimationFrame(frame);
      }
      function scrollTo(node, block, duration, done) {
        if (!node || !activeSeat.list.contains(node)) {done?.(); return;}
        const scrollables = [];
        const targetBounds = node.getBoundingClientRect();
        let innerDelta = 0;
        for (let parent = node.parentElement; parent && activeSeat.list.contains(parent); parent = parent.parentElement) {
          if (!scrollable(parent)) continue;
          const viewportBounds = parent.getBoundingClientRect();
          // Plan against the final position after inner scrolls, so an outer
          // container cannot double-count movement made by an inner one.
          const top = targetBounds.top - innerDelta, bottom = targetBounds.bottom - innerDelta;
          if (block !== 'center' && top >= viewportBounds.top && bottom <= viewportBounds.bottom) continue;
          const target = block === 'center'
            ? parent.scrollTop + top - viewportBounds.top - (parent.clientHeight - targetBounds.height) / 2
            : parent.scrollTop + top - viewportBounds.top;
          const clamped = Math.max(0, Math.min(parent.scrollHeight - parent.clientHeight, target));
          innerDelta += clamped - parent.scrollTop;
          scrollables.push({parent, target:clamped});
        }
        if (!scrollables.length) {done?.(); return;}
        let remaining = scrollables.length;
        let completed = false;
        const complete = () => {
          if (completed || --remaining > 0) return;
          completed = true;
          done?.();
        };
        for (const {parent, target} of scrollables) animateScroll(parent, target, duration, complete);
      }
      let phase = 'locate';
      function expand(row, key) {
        if (row?.getAttribute('aria-expanded') !== 'false') return false;
        if (expanded.has(key)) return true;
        expanded.add(key); row.click();
        phase = 'reveal';
        global.clearTimeout(motionTimer);
        motionTimer = global.setTimeout(() => {motionTimer = undefined; phase = 'locate'; schedule();}, reducedMotion() ? 0 : 250);
        return true;
      }
      function highlight(session, mode) {
        if (stopped) return;
        if (exact('session:' + initial.id, 'treeitem') !== session || !viewport(session)) {stop(FAILURE); return;}
        phase = mode;
        global.clearTimeout(deadline);
        global.clearTimeout(motionTimer);
        markMotionTarget(session, mode);
        motionTimer = global.setTimeout(() => stop(), reducedMotion() ? 1500 : 2000);
      }
      function scroll(session) {
        // Only ancestors inside the verified browser list seat; never body,
        // document, conversation, or the surrounding sidebar shell.
        if (viewport(session)) {highlight(session, 'direct'); return;}
        phase = 'scroll-target';
        scrollTo(session, 'center', reducedMotion() ? 0 : 400, () => {
          highlight(session, reducedMotion() ? 'direct' : 'halo');
        });
      }
      function check() {
        timer = undefined;
        if (stopped) return;
        try {
          const current = identity();
          if (!current || current.id !== initial.id || current.key !== initial.key) {stop(); return;}
          const nextSeat = structure();
          if (!activeSeat.header.isConnected || nextSeat?.header !== activeSeat.header || nextSeat.list !== activeSeat.list || nextSeat.search !== activeSeat.search) {stop(); return;}
          if ((activeSeat.search.querySelector('input[type="text"]')?.value || '').trim()) {stop(FAILURE); return;}
          if (motionTarget && (!visible(motionTarget) || motionTarget.getAttribute('data-row-key') !== 'session:' + initial.id || !activeSeat.list.contains(motionTarget))) {stop(); return;}
          if (phase !== 'locate') return;
          const session = exact('session:' + current.id, 'treeitem');
          const header = exact('workspace:' + current.key, 'treeitem');
          if (session && session.getAttribute('aria-hidden') !== 'true') {scroll(session); return;}
          if (header?.getAttribute('aria-expanded') === 'false') {
            if (!viewport(header)) {
              phase = 'scroll-header';
              scrollTo(header, 'nearest', reducedMotion() ? 0 : 400, () => {
                if (stopped) return;
                phase = 'locate'; schedule();
              });
              return;
            }
            if (expand(header, current.key)) return;
          }
          if (!header && current.target && typeof current.target.path === 'string') {
            const child = folderPath(current.target.path);
            const parents = current.items.filter(item => item.workspaceId !== current.key && typeof item.path === 'string' &&
              child !== folderPath(item.path) && child.startsWith(folderPath(item.path) + '/'))
              .sort((a,b) => folderPath(a.path).length - folderPath(b.path).length);
            for (const parent of parents) if (expand(exact('workspace:' + parent.workspaceId, 'treeitem'), parent.workspaceId)) return;
          }
          // Native grouped overflow encodes direction in aria-expanded. A true
          // value is Show less: never click it. Flat mode has no overflow control.
          const more = exact('overflow:' + current.key);
          if (header && more?.tagName === 'BUTTON' && !more.disabled && more.getAttribute('aria-expanded') === 'false') {
            const rendered = all(activeSeat.list, '[data-row-key]').filter(row => row.getAttribute('data-row-key').startsWith('session:')).map(row => row.getAttribute('data-row-key')).join('|');
            const progress = current.key + ':' + rendered;
            if (!overflowSeen.has(progress)) {
              overflowSeen.add(progress); more.click(); schedule(); return;
            }
          }
          // Wait only for actual DOM/store changes, with one hard deadline.
        } catch {stop(FAILURE);}
      }
      try {
        for (const source of sources) subscriptions.push(source.subscribe(schedule));
        observer = new global.MutationObserver(schedule);
        observer.observe(activeSeat.region, {childList:true, subtree:true, attributes:true, attributeFilter:['aria-expanded', 'data-row-key']});
        for (const name of INPUT_EVENTS) document.addEventListener(name, interrupt, true);
        document.addEventListener('selectionchange', selectionChanged, true);
        deadline = global.setTimeout(() => stop(FAILURE), 8000);
        check();
      } catch {stop(FAILURE);}
    }
    function dispose() {
      if (disposed) return;
      disposed = true; global.clearTimeout(mountTimer); lifecycle?.disconnect(); unmount(); style.remove();
      if (installed === dispose) installed = undefined;
    }
    installed = dispose;
    try {
      lifecycle = new global.MutationObserver(records => {
        // Most conversation mutations are irrelevant. Existing valid seats need
        // no scan; only disconnection or direct header ordering changes matter.
        if (!seat || !seat.header.isConnected || !seat.list.isConnected || seat.button.parentElement !== seat.header ||
            seat.button.nextElementSibling !== seat.search || records.some(record => record.target === seat.header)) scheduleMount();
      });
      lifecycle.observe(document.body, {childList:true, subtree:true});
      mount();
    } catch {dispose();}
    return dispose;
  }
  global.__DeepSearchSidebarLocate = {install};
})(window);
