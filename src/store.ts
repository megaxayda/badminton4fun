import type { AppData, Session } from './types';

const KEY = 'badminton4fun:v1';

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const emptyData = (): AppData => ({ version: 1, currentId: null, sessions: [], avatars: {} });

/** Returns the data if it has the expected shape, otherwise null. */
export function parseData(text: string): AppData | null {
  try {
    const d = JSON.parse(text);
    if (!d || d.version !== 1 || !Array.isArray(d.sessions)) return null;
    for (const s of d.sessions) {
      if (typeof s.id !== 'string' || !Array.isArray(s.players) || !Array.isArray(s.courts) || !Array.isArray(s.matches))
        return null;
    }
    if (!d.avatars || typeof d.avatars !== 'object' || Array.isArray(d.avatars)) d.avatars = {};
    if (!d.sessions.some((s: Session) => s.id === d.currentId)) d.currentId = d.sessions[0]?.id ?? null;
    return d as AppData;
  } catch {
    return null;
  }
}

export function load(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    return (raw && parseData(raw)) || emptyData();
  } catch {
    return emptyData();
  }
}

export function save(d: AppData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // Storage full or blocked: the app keeps working in memory.
  }
}

export function newSession(name: string, courts: number, target: number, playerNames: string[] = []): Session {
  return {
    id: newId(),
    name,
    createdAt: Date.now(),
    target,
    players: playerNames.map((n) => ({ id: newId(), name: n, active: true, joinedAt: 0 })),
    courts: Array.from({ length: courts }, () => ({ a: null, b: null, startedAt: null })),
    matches: [],
  };
}

export function exportJson(d: AppData): void {
  const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `badminton4fun-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
