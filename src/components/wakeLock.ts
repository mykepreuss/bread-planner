/** A held screen wake lock, as the browser gives it. */
export type ScreenLock = { released: boolean; release(): Promise<void> };

/** The parts of the browser `keepScreenOn` uses, so tests can stand in for them. */
export type WakeLockHost = {
  document: {
    visibilityState: string;
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  };
  wakeLock?: { request(type: 'screen'): Promise<ScreenLock> };
};

/**
 * What tries the wake lock again: coming back to the page, and a tap, click or key press, which Safari needs before
 * the first lock. A click as well as a pointerdown, so a tap counts however iOS treats the touch.
 */
const RETRY_ON = ['visibilitychange', 'pointerdown', 'click', 'keydown'];

/**
 * Keeps the screen on while the planner is open and in front, at Michael's request on November 29, 2026 (decision 43),
 * so a phone on the counter doesn't dim or sleep. The browser lets the lock go when the page is hidden, the phone is
 * locked or the tab changes, so it is taken again when the page comes back. A refused request, which Safari can make
 * until the page has been touched, is tried again at the next tap or key press. Where the browser has no wake lock,
 * nothing happens. Returns a function that lets the lock go and stops trying.
 */
export function keepScreenOn({ document: doc, wakeLock }: WakeLockHost) {
  if (!wakeLock) return () => {};
  let lock: ScreenLock | null = null,
    asking = false,
    stopped = false;
  const take = async () => {
    if (stopped || asking || (lock && !lock.released) || doc.visibilityState !== 'visible') return;
    asking = true;
    try {
      const taken = await wakeLock.request('screen');
      if (stopped) await taken.release();
      else lock = taken;
    } catch {
      // Refused or not allowed here: the next tap, key press or return to the page tries again.
    } finally {
      asking = false;
    }
  };
  const retry = () => void take();
  for (const type of RETRY_ON) doc.addEventListener(type, retry);
  void take();
  return () => {
    stopped = true;
    for (const type of RETRY_ON) doc.removeEventListener(type, retry);
    if (lock && !lock.released) lock.release().catch(() => {});
  };
}
