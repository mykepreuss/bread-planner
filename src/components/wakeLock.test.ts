import test from 'node:test';
import assert from 'node:assert/strict';
import { keepScreenOn, type ScreenLock, type WakeLockHost } from './wakeLock.ts';

/** A page and wake lock standing in for the browser's: `refuse` makes the next requests fail, `hide`/`show` switch away and back. */
function browser({ refuse = 0, visible = true } = {}) {
  const listeners = new Map<string, Set<() => void>>(),
    locks: (ScreenLock & { releases: number })[] = [];
  let refusals = refuse;
  const doc = {
    visibilityState: visible ? 'visible' : 'hidden',
    addEventListener: (type: string, f: () => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(f)),
    removeEventListener: (type: string, f: () => void) => void listeners.get(type)?.delete(f),
  };
  const wakeLock = {
    request: async (type: 'screen') => {
      assert.equal(type, 'screen');
      if (refusals > 0) {
        refusals--;
        throw new DOMException('Not allowed', 'NotAllowedError');
      }
      const lock = {
        released: false,
        releases: 0,
        release: async () => {
          lock.released = true;
          lock.releases++;
        },
      };
      locks.push(lock);
      return lock;
    },
  };
  const fire = async (type: string) => {
    for (const f of listeners.get(type) ?? []) f();
    await settle();
  };
  return {
    host: { document: doc, wakeLock } satisfies WakeLockHost,
    locks,
    held: () => locks.filter((l) => !l.released).length,
    listening: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    fire,
    // The browser lets the lock go when the page is hidden, and fires visibilitychange each way.
    hide: async () => {
      doc.visibilityState = 'hidden';
      for (const l of locks) l.released = true;
      await fire('visibilitychange');
    },
    show: async () => {
      doc.visibilityState = 'visible';
      await fire('visibilitychange');
    },
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the screen stays on while the planner is open and in front, and again each time it comes back (decision 43)', async () => {
  const b = browser();
  keepScreenOn(b.host);
  await settle();
  assert.equal(b.held(), 1, 'taken when the planner opens');
  await b.fire('pointerdown');
  assert.equal(b.locks.length, 1, 'a tap while it is held asks for nothing more');
  await b.hide();
  assert.equal(b.held(), 0, 'the browser lets it go while the page is hidden');
  assert.equal(b.locks.length, 1, 'and nothing is asked for while hidden');
  await b.show();
  assert.equal(b.held(), 1, 'taken again on coming back');
  assert.equal(b.locks.length, 2);
});

test('a tap while the first request is still pending asks for nothing more', async () => {
  const b = browser();
  keepScreenOn(b.host);
  await b.fire('pointerdown');
  await b.fire('click');
  assert.equal(b.locks.length, 1);
  assert.equal(b.held(), 1);
});

test('a page opened in the background takes the lock once it is shown', async () => {
  const b = browser({ visible: false });
  keepScreenOn(b.host);
  await settle();
  assert.equal(b.locks.length, 0);
  await b.show();
  assert.equal(b.held(), 1);
});

test('a refused request, as Safari can give before the page is touched, is tried again at the next tap or key press', async () => {
  const b = browser({ refuse: 2 });
  keepScreenOn(b.host);
  await settle();
  assert.equal(b.held(), 0, 'refused on opening');
  await b.fire('pointerdown');
  assert.equal(b.held(), 0, 'refused again');
  await b.fire('keydown');
  assert.equal(b.held(), 1, 'taken at the key press');
  const c = browser({ refuse: 1 });
  keepScreenOn(c.host);
  await settle();
  await c.fire('click');
  assert.equal(c.held(), 1, 'or at a click');
});

test('without a wake lock in the browser nothing happens, and stopping lets the lock go and stops listening', async () => {
  const none = browser();
  const stopNone = keepScreenOn({ document: none.host.document });
  assert.equal(none.listening(), 0);
  stopNone();
  const b = browser();
  const stop = keepScreenOn(b.host);
  await settle();
  assert.ok(b.listening() > 0);
  stop();
  await settle();
  assert.equal(b.held(), 0, 'let go');
  assert.equal(b.listening(), 0, 'no longer listening');
  await b.show();
  assert.equal(b.locks.length, 1, 'nothing more is asked for');
});

test('a lock granted after stopping is let go at once', async () => {
  const b = browser();
  const stop = keepScreenOn(b.host);
  stop();
  await settle();
  assert.equal(b.locks.length, 1);
  assert.equal(b.held(), 0);
});
