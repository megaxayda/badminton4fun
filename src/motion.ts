/**
 * Whether the app animates.
 *
 * Devices can ask for less motion (on Windows: Settings > Accessibility > Visual effects >
 * Animation effects off; similar switches exist on iOS, Android and macOS). By default the
 * app respects that and shows still frames. Because many people turn that switch off just to
 * make the desktop feel faster, the Menu tab lets you override it either way.
 *
 * The decision is published as <html data-motion="on|off">, which the stylesheet reads, and
 * through reduceMotion() for animations driven by script.
 */

export type MotionChoice = 'auto' | 'on' | 'off';

const KEY = 'badminton4fun:motion';

let choice: MotionChoice = 'auto';
try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'on' || saved === 'off') choice = saved;
} catch {
  // Storage blocked: keep the default.
}

/** True when the device itself asks for less motion. */
export const deviceReducesMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const motionChoice = () => choice;

/** True when animations should be replaced by still frames. */
export const reduceMotion = () => choice === 'off' || (choice === 'auto' && deviceReducesMotion());

/** Publish the current decision to the stylesheet. Call at start-up and after every change. */
export function applyMotion(): void {
  document.documentElement.dataset.motion = reduceMotion() ? 'off' : 'on';
}

export function setMotionChoice(next: MotionChoice): void {
  choice = next;
  try {
    if (next === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the app is closed.
  }
  applyMotion();
}
