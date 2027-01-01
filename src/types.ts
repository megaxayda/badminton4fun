export interface Player {
  id: string;
  name: string;
  /** false = resting or gone home; never suggested for a court. */
  active: boolean;
  /** Number of finished matches in the session when the player joined. */
  joinedAt: number;
}

/** A court holds zero, one (waiting for an opponent) or two (playing) players. */
export interface Court {
  a: string | null;
  b: string | null;
  startedAt: number | null;
}

/** A finished match. Only the winner is recorded, never the score. */
export interface Match {
  id: string;
  court: number;
  a: string;
  b: string;
  winner: string;
  target: number;
  startedAt: number;
  endedAt: number;
}

export interface Session {
  id: string;
  name: string;
  createdAt: number;
  /** Set when the session has been ended; cleared when it is continued. */
  closedAt?: number | null;
  /** Points to win a match ("count"). */
  target: number;
  players: Player[];
  courts: Court[];
  matches: Match[];
}

export interface AppData {
  version: 1;
  currentId: string | null;
  sessions: Session[];
  /**
   * Avatar choice per player name (lower-cased), shared by all sessions, so a returning
   * name keeps its face. The number counts how many times the avatar was rotated.
   */
  avatars?: Record<string, number>;
}
