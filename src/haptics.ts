/**
 * Haptic feedback: a short vibration on every tap, and stronger patterns for key moments.
 *
 * Android browsers support the Vibration API. iPhones do not, but iOS 18+ gives a small
 * haptic tick whenever a switch-style checkbox is toggled, so there we toggle a hidden one.
 * On devices with neither, every call is a harmless no-op.
 */

export type Haptic = 'tap' | 'start' | 'success' | 'warn';

const KEY = 'badminton4fun:haptics';

/** Vibration patterns in milliseconds (vibrate, pause, vibrate, ...). */
const PATTERNS: Record<Haptic, number | number[]> = {
  tap: 10,
  start: 25,
  success: [20, 50, 40],
  warn: [40, 60, 40],
};

const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

let enabled = true;
try {
  enabled = localStorage.getItem(KEY) !== 'off';
} catch {
  // Storage blocked: keep the default.
}

export const hapticsOn = () => enabled;

export function setHaptics(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked: the choice lasts until the app is closed.
  }
  if (on) haptic('start');
}

/** One haptic tick on iOS, by toggling a hidden switch through its label. */
function iosTick(): void {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.appendChild(input);
  document.head.appendChild(label);
  label.click();
  label.remove();
}

export function haptic(kind: Haptic = 'tap'): void {
  if (!enabled) return;
  try {
    if (canVibrate) {
      navigator.vibrate(PATTERNS[kind]);
    } else {
      iosTick();
      // iOS has a single tick strength, so stronger moments get a second tick.
      if (kind === 'success' || kind === 'warn') setTimeout(iosTick, 120);
    }
  } catch {
    // Haptics are a nicety; never let them break a tap.
  }
}

/** Give every button in the app a light tick when touched. Call once at start-up. */
export function installTapHaptics(): void {
  const isButton = (e: Event) => e.target instanceof Element && e.target.closest('button') !== null;
  // Android: vibrate the moment the finger lands, which feels most responsive.
  document.addEventListener('pointerdown', (e) => canVibrate && isButton(e) && haptic('tap'), { passive: true });
  // iOS: the switch trick only works from a completed tap.
  document.addEventListener('click', (e) => !canVibrate && isButton(e) && haptic('tap'), true);
}
