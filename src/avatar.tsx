import { createAvatar } from '@dicebear/core';
import * as funEmoji from '@dicebear/fun-emoji';

/**
 * Avatars are drawn on the device by the DiceBear library ("Fun Emoji" set by Davis Uche,
 * CC BY 4.0), so they work offline and no player name ever leaves the phone.
 *
 * The picture depends only on the seed. The seed is the player's name plus a counter, so the
 * same name always gets the same face, and "rotating" just bumps the counter.
 */

const cache = new Map<string, string>();

// Only cheerful faces: the sad, crying, angry, sick, masked, shouting, sleepy and closed-eye parts are left out.
const EYES = ['cute', 'wink', 'wink2', 'plain', 'glasses', 'love', 'stars', 'shades'] as const;
const MOUTHS = ['lilSmile', 'cute', 'wideSmile', 'smileTeeth', 'smileLol', 'tongueOut', 'kissHeart'] as const;

export const avatarKey = (name: string) => name.trim().toLowerCase();

export const avatarSeed = (name: string, avatars: Record<string, number> | undefined) => {
  const key = avatarKey(name);
  return `${key}#${avatars?.[key] ?? 0}`;
};

function uri(seed: string): string {
  let u = cache.get(seed);
  if (!u) {
    u = createAvatar(funEmoji, { seed, radius: 50, eyes: [...EYES], mouth: [...MOUTHS] }).toDataUri();
    cache.set(seed, u);
  }
  return u;
}

export function Avatar({ seed }: { seed: string }) {
  return <img class="avatar" src={uri(seed)} alt="" draggable={false} />;
}
