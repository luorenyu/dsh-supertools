(function (window) {
  'use strict';

  const INTERVAL = 400;
  const BLOCKED_CONTEXT = [
    'iframe', 'webview', '[data-webview]', '[data-input-context="webview"]',
  ].join(',');
  const TERMINAL_CONTEXT = [
    '.xterm', '.xterm-helper-textarea', '[role="terminal"]', '[data-terminal]',
    '[data-terminal-input]', '[data-terminal-id]', '[data-keyboard-context="terminal"]',
    '[data-input-context="terminal"]',
  ].join(',');

  // Observe at window capture without stopping or canceling any key. In the terminal,
  // downstream consumption of plain Shift is not a veto; other contexts still honor it.
  function install({target = window, document = window.document, open,
    enabled = () => true, now = () => window.performance.now()} = {}) {
    if (typeof open !== 'function') throw new TypeError('Project gesture requires open');
    if (!target || typeof target.addEventListener !== 'function') {
      throw new TypeError('Project gesture requires an event target');
    }

    let disposed = false;
    let composing = false;
    let cooldownUntil = -Infinity;
    let version = 0;
    let candidate = null;
    const held = new Set();
    const listeners = [];

    function reset() {
      candidate = null;
      version += 1;
    }

    function safeEnabled() {
      try { return !disposed && Boolean(enabled()); } catch (_) { return false; }
    }

    function matches(node, selector) {
      const element = node && (node.nodeType === 1 ? node : node.parentElement);
      return Boolean(element && typeof element.closest === 'function' && element.closest(selector));
    }

    function context(event) {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      const focus = document && document.activeElement;
      if (path.some(node => matches(node, BLOCKED_CONTEXT)) || matches(focus, BLOCKED_CONTEXT)) return null;
      return {origin: path[0] || event.target, focus,
        terminal: path.some(node => matches(node, TERMINAL_CONTEXT)) || matches(focus, TERMINAL_CONTEXT)};
    }

    function shiftId(event) {
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') return event.code;
      return event.location === 2 ? 'ShiftRight' : 'ShiftLeft';
    }

    function invalid(event, time) {
      return !Number.isFinite(time) || !safeEnabled() || composing || time <= cooldownUntil ||
        event.defaultPrevented || event.repeat || event.isComposing ||
        event.keyCode === 229 || event.which === 229 || event.key === 'Dead' ||
        event.ctrlKey || event.metaKey || event.altKey ||
        (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph'));
    }

    function sameContext(a, b) {
      return a && b && a.origin === b.origin && a.focus === b.focus && a.terminal === b.terminal;
    }

    function keydown(event) {
      const time = now();
      const isShift = event.key === 'Shift';
      const id = isShift ? shiftId(event) : (event.code || event.key);
      const alreadyHeld = held.size !== 0;
      held.add(id);
      const current = context(event);
      if (!isShift || invalid(event, time) || !event.shiftKey || alreadyHeld || !current) {
        reset();
        return;
      }
      if (candidate && (!sameContext(candidate.context, current) ||
          time < candidate.started || time - candidate.started > INTERVAL)) reset();
      if (!candidate) candidate = {started: time, context: current, events: [], taps: 0};
      candidate.down = id;
      candidate.events.push(event);
    }

    function keyup(event) {
      const time = now();
      const id = event.key === 'Shift' ? shiftId(event) : (event.code || event.key);
      const wasHeld = held.has(id);
      held.delete(id);
      const current = context(event);
      if (event.key !== 'Shift' || invalid(event, time) || event.shiftKey || held.size ||
          !wasHeld || !candidate || candidate.down !== id ||
          !sameContext(candidate.context, current) || time < candidate.started ||
          time - candidate.started > INTERVAL) {
        reset();
        return;
      }
      candidate.events.push(event);
      candidate.down = null;
      candidate.taps += 1;
      if (candidate.taps !== 2) return;
      const completed = candidate;
      reset();
      const completedVersion = version;
      // A microtask may run between listeners for native input. Defer until after dispatch.
      window.setTimeout(() => {
        if (disposed || version !== completedVersion || !safeEnabled() || composing ||
            (!completed.context.terminal && completed.events.some(key => key.defaultPrevented)) ||
            completed.context.focus !== (document && document.activeElement) ||
            matches(completed.context.focus, BLOCKED_CONTEXT) ||
            matches(completed.context.origin, BLOCKED_CONTEXT)) return;
        // Invalidate before calling application code, including reentrant dispatch.
        reset();
        open();
      });
    }

    function interrupt() {
      held.clear();
      reset();
    }

    function compositionstart() {
      composing = true;
      interrupt();
    }

    function compositionend() {
      composing = false;
      cooldownUntil = now() + INTERVAL;
      interrupt();
    }

    function listen(emitter, name, handler) {
      if (!emitter || typeof emitter.addEventListener !== 'function') return;
      emitter.addEventListener(name, handler, true);
      listeners.push(() => emitter.removeEventListener(name, handler, true));
    }

    listen(target, 'keydown', keydown);
    listen(target, 'keyup', keyup);
    for (const name of ['blur', 'focus', 'focusin', 'focusout', 'pointerdown',
      'pointerup', 'pointermove', 'pointercancel', 'mousedown', 'mouseup',
      'touchstart', 'touchend']) listen(target, name, interrupt);
    listen(target, 'compositionstart', compositionstart);
    listen(target, 'compositionend', compositionend);
    // Document visibility events need not reach a non-window target.
    listen(document, 'visibilitychange', interrupt);

    return function dispose() {
      if (disposed) return;
      disposed = true;
      interrupt();
      for (const remove of listeners.splice(0)) remove();
    };
  }

  window.__DeepSearchProjectGesture = {install};
})(window);
