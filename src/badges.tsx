import type { ComponentChildren } from 'preact';

/**
 * Icon badges shown as a small sticker on the corner of a player's avatar on court.
 * They replace text labels, which got cropped on narrow seats.
 */

export type BadgeKind = 'crown' | 'flame' | 'loop' | 'spark' | 'trophy';

export interface Badge {
  kind: BadgeKind;
  /** Number shown next to the icon (the flame's run of wins). */
  n?: number;
}

/** Winning badges are yellow; the neutral ones are white. */
const WINNING: Record<BadgeKind, boolean> = { crown: true, flame: true, trophy: true, loop: false, spark: false };

/** What each badge means, for screen readers and the legend in the Menu tab. */
export const BADGE_MEANING: Record<BadgeKind, string> = {
  crown: 'Winner stays on',
  flame: 'Wins in a row',
  loop: 'Stays on after a loss, because the bench was short',
  spark: 'First match of the session',
  trophy: 'Winner of the match just finished',
};

export const BADGE_ORDER: BadgeKind[] = ['crown', 'flame', 'loop', 'spark', 'trophy'];

const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

const ICONS: Record<BadgeKind, ComponentChildren> = {
  crown: <path d="M4 18h16M5 18L3.5 8l5 4L12 5l3.5 7 5-4L19 18" {...stroke} />,
  flame: <path d="M12 2.5c.8 3.2 5.5 5.2 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.200 1-3.600 2.200-4.600 0 2 .8 3.100 1.800 3.100.3-3.200-.8-5.500 1.500-9z" fill="currentColor" />,
  loop: <path d="M4 12V9.500a3 3 0 0 1 3-3h11M15.500 3.500l3 3-3 3M20 12v2.500a3 3 0 0 1-3 3H6M8.500 20.500l-3-3 3-3" {...stroke} />,
  spark: <path d="M12 2.500l2.300 7.200 7.200 2.300-7.200 2.300-2.300 7.200-2.300-7.200-7.200-2.300 7.200-2.300z" fill="currentColor" />,
  trophy: (
    <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5.500H5a3 3 0 0 0 3.200 4M16 5.500h3a3 3 0 0 1-3.200 4M12 13v4M8.500 20h7M10 17h4" {...stroke} />
  ),
};

export const BadgeIcon = ({ kind }: { kind: BadgeKind }) => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
    {ICONS[kind]}
  </svg>
);

const label = (b: Badge) => (b.kind === 'flame' && b.n ? `${b.n} wins in a row` : BADGE_MEANING[b.kind]);

export function Sticker({ badge }: { badge: Badge }) {
  return (
    <span class={`sticker ${WINNING[badge.kind] ? 'winning' : ''}`} role="img" aria-label={label(badge)} title={label(badge)}>
      <BadgeIcon kind={badge.kind} />
      {badge.n !== undefined && badge.n}
    </span>
  );
}
