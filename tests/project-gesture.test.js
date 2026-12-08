import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../project-gesture.js', import.meta.url), 'utf8');

function harness(focusSelector) {
  const focus = {
    nodeType: 1,
    closest: selectors => selectors.split(',').includes(focusSelector) ? focus : null,
  };
  const listeners = new Map();
  const sink = () => ({
    addEventListener(type, fn, capture) {
      assert.equal(capture, true);
      (listeners.get(this) ?? listeners.set(this, new Map()).get(this)).set(type, fn);
    },
    removeEventListener(type, fn, capture) {
      assert.equal(capture, true);
      assert.equal(listeners.get(this).get(type), fn);
      listeners.get(this).delete(type);
    },
  });
  const document = Object.assign(sink(), {activeElement: focus});
  const window = Object.assign(sink(), {document, setTimeout});
  runInNewContext(source, {window});
  let time = 0, opened = 0, enabled = true;
  const dispose = window.__DeepSearchProjectGesture.install({
    open: () => { opened += 1; }, now: () => time, enabled: () => enabled,
  });

  function dispatch(type, props = {}, onTarget = () => {}) {
    time += 25;
    let path = [focus, document, window];
    const event = {
      key: 'Shift', code: 'ShiftLeft', shiftKey: type === 'keydown',
      target: focus, composedPath: () => path, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; }, ...props,
    };
    listeners.get(window)?.get(type)?.(event);
    assert.equal(event.stopped, undefined, 'gesture must not stop any key');
    assert.equal(event.defaultPrevented, props.defaultPrevented ?? false, 'gesture must not cancel any key');
    onTarget(event);
    path = [];
  }

  function tap(options = {}, onTarget) {
    dispatch('keydown', options, onTarget);
    dispatch('keyup', options, onTarget);
  }

  return {
    dispatch, tap, dispose, listeners,
    advance: ms => { time += ms; }, disable: () => { enabled = false; },
    result: async () => { await new Promise(resolve => setTimeout(resolve, 0)); return opened; },
  };
}

test('two complete Shift taps open once in the ordinary application window', async () => {
  const h = harness();
  h.tap();
  assert.equal(await h.result(), 0);
  h.dispatch('keydown', {code: 'ShiftRight'});
  assert.equal(await h.result(), 0);
  h.dispatch('keyup', {code: 'ShiftRight'});
  assert.equal(await h.result(), 1);
  h.tap();
  assert.equal(await h.result(), 1);
});

test('focused xterm receives the keys but cannot swallow Double Shift from window capture', async () => {
  const h = harness('.xterm-helper-textarea');
  let received = 0;
  const consume = event => {
    received += 1;
    event.preventDefault();
    event.stopPropagation();
  };
  h.tap({}, consume);
  h.tap({}, consume);
  assert.equal(received, 4);
  assert.equal(await h.result(), 1);
});

test('ordinary downstream cancellation and embedded views still block the gesture', async () => {
  const ordinary = harness();
  ordinary.tap({}, event => event.preventDefault());
  ordinary.tap();
  assert.equal(await ordinary.result(), 0);
  const embedded = harness('iframe');
  embedded.tap();
  embedded.tap();
  assert.equal(await embedded.result(), 0);
});

test('terminal repeats, chords, and IME do not count as plain taps', async t => {
  const nonShift = {key: 'F', code: 'KeyF', shiftKey: true};
  const cases = {
    repeat: h => h.dispatch('keydown', {repeat: true}),
    modifier: h => h.dispatch('keydown', {metaKey: true}),
    'overlapping Shifts': h => {
      h.dispatch('keydown', {code: 'ShiftRight'});
      h.dispatch('keyup', {code: 'ShiftRight', shiftKey: true});
    },
    'Shift with a letter': h => {
      h.dispatch('keydown', nonShift);
      h.dispatch('keyup', nonShift);
    },
    'composing key': h => h.dispatch('keydown', {isComposing: true}),
    'composition events': h => {
      h.dispatch('compositionstart');
      h.dispatch('compositionend');
    },
    'window blur': h => h.dispatch('blur'),
    'focus change': h => h.dispatch('focusin'),
    'slow taps': h => h.advance(401),
  };
  for (const [name, interrupt] of Object.entries(cases)) {
    await t.test(name, async () => {
      const h = harness('.xterm');
      h.tap();
      h.dispatch('keydown');
      interrupt(h);
      h.dispatch('keyup');
      assert.equal(await h.result(), 0);
      h.advance(401);
      h.tap();
      h.tap();
      assert.equal(await h.result(), 1);
    });
  }
});

test('dispose removes listeners and cancels a pending open', async () => {
  const h = harness();
  h.tap();
  h.tap();
  h.dispose();
  h.dispose();
  assert.ok([...h.listeners.values()].every(entries => entries.size === 0));
  assert.equal(await h.result(), 0);
});

test('eligibility is checked again before opening', async () => {
  const h = harness();
  h.tap();
  h.tap();
  h.disable();
  assert.equal(await h.result(), 0);
});
