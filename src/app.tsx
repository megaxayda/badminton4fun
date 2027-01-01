import { useEffect, useRef, useState } from 'preact/hooks';
import {
  bench,
  computeStats,
  finishMatch,
  isEmpty,
  isFull,
  pairKey,
  settle,
  startMatch,
  suggestPairs,
  waited,
  type Pair,
  type Stats,
} from './scheduler';
import { exportJson, load, newId, newSession, parseData, save } from './store';
import type { AppData, Court, Session } from './types';
import { Avatar, avatarKey, avatarSeed } from './avatar';
import { haptic, hapticsOn, setHaptics } from './haptics';
import { Rally, Shuttle } from './rally';
import { BADGE_MEANING, BADGE_ORDER, Sticker, type Badge } from './badges';
import { deviceReducesMotion, motionChoice, setMotionChoice, type MotionChoice } from './motion';
import type { ComponentChildren } from 'preact';

type Tab = 'courts' | 'table' | 'history' | 'menu';
const TARGETS = [11, 15, 21, 30];
const FRESH_MS = 8000;
/** How long the winner stays highlighted before the court moves on. */
const WIN_SHOW_MS = 700;

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const defaultName = () => `Session ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;

export function App() {
  const [data, setData] = useState<AppData>(load);
  const [tab, setTab] = useState<Tab>('courts');
  const [edit, setEdit] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; undo: boolean; key: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const undoStack = useRef<string[]>([]);

  const session = data.sessions.find((s) => s.id === data.currentId) ?? null;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep the screen on while the app is open, where the browser supports it.
  useEffect(() => {
    let lock: { release?: () => void } | undefined;
    const request = async () => {
      try {
        if (document.visibilityState === 'visible') lock = await (navigator as any).wakeLock?.request('screen');
      } catch {
        // Not supported or refused: nothing to do.
      }
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      lock?.release?.();
    };
  }, []);

  const commit = (d: AppData) => {
    setData(d);
    save(d);
  };
  const say = (text: string, undo = false) => setToast({ text, undo, key: Date.now() });
  const buzz = () => haptic('start');

  /** Apply a change to the current session, remembering the previous state for Undo. */
  function update(fn: (s: Session) => void) {
    if (!session) return;
    const before = JSON.stringify(session);
    const d = structuredClone(data);
    const s = d.sessions.find((x) => x.id === d.currentId)!;
    fn(s);
    if (JSON.stringify(s) === before) return;
    undoStack.current.push(before);
    if (undoStack.current.length > 30) undoStack.current.shift();
    commit(d);
  }

  function undo() {
    const prev = undoStack.current.pop();
    if (!prev) return say('Nothing to undo');
    haptic('warn');
    const s: Session = JSON.parse(prev);
    const d = structuredClone(data);
    const i = d.sessions.findIndex((x) => x.id === s.id);
    if (i < 0) return;
    d.sessions[i] = s;
    commit(d);
    setEdit(null);
    say('Undone');
  }

  /** Replace everything (new session, switch, import): Undo history no longer applies. */
  function replace(d: AppData) {
    undoStack.current = [];
    setEdit(null);
    commit(d);
  }

  // No open session (none yet, or the current one was ended): show the home screen.
  if (!session || session.closedAt) {
    return (
      <Home
        data={data}
        onCreate={(name, courts, target, players) => {
          const s = newSession(name, courts, target, players);
          setTab('courts');
          replace({ ...data, currentId: s.id, sessions: [...data.sessions, s] });
        }}
        onContinue={(id) => {
          const d = structuredClone(data);
          d.sessions.find((x) => x.id === id)!.closedAt = null;
          d.currentId = id;
          setTab('courts');
          replace(d);
        }}
        onDelete={(id) => {
          const sessions = data.sessions.filter((x) => x.id !== id);
          replace({ ...data, sessions, currentId: id === data.currentId ? null : data.currentId });
        }}
        onImport={replace}
      />
    );
  }

  /** End the session: it keeps its courts and history, and can be continued from the home screen. */
  const endSession = () => {
    const d = structuredClone(data);
    d.sessions.find((x) => x.id === d.currentId)!.closedAt = Date.now();
    replace(d);
  };

  const nameOf = (id: string | null) => session.players.find((p) => p.id === id)?.name ?? '?';

  /** The player's avatar. Keyed by seed, so a rotated avatar remounts and pops in. */
  const face: Face = (id) => {
    const seed = avatarSeed(nameOf(id), data.avatars);
    return <Avatar key={seed} seed={seed} />;
  };
  /** Switch a player to their next avatar. Remembered for that name across sessions. */
  const rotateAvatar = (id: string) => {
    const key = avatarKey(nameOf(id));
    commit({ ...data, avatars: { ...data.avatars, [key]: (data.avatars?.[key] ?? 0) + 1 } });
  };

  const actions = {
    win(ci: number, pid: string) {
      setEdit(null);
      update((s) => finishMatch(s, ci, pid, Date.now(), newId));
      say(`${nameOf(pid)} won`, true);
    },
    start(ci: number, pair: Pair) {
      update((s) => startMatch(s, ci, pair[0], pair[1], Date.now()));
      buzz();
    },
    /** Tap on a bench player: put them on the court being edited, or on the first court with room. */
    pick(pid: string) {
      let ci = edit;
      if (ci === null) {
        ci = session.courts.findIndex((c) => !isFull(c));
        if (ci < 0) return say('All courts are busy. Tap Change on a court first.');
      }
      const target = ci;
      if (isFull(session.courts[target])) return say('Tap a player on that court to take them off first.');
      let nowFull = false;
      update((s) => {
        const c = s.courts[target];
        if (c.a === null) c.a = pid;
        else c.b = pid;
        nowFull = isFull(c);
        if (nowFull) c.startedAt = Date.now();
      });
      setEdit(nowFull ? null : target);
      buzz();
    },
    unseat(ci: number, slot: 'a' | 'b') {
      update((s) => {
        s.courts[ci][slot] = null;
        s.courts[ci].startedAt = null;
      });
    },
    toggleEdit(ci: number) {
      if (edit === ci) {
        setEdit(null);
        update((s) => settle(s, Date.now()));
      } else setEdit(ci);
    },
    addPlayer(raw: string): boolean {
      const name = raw.trim().replace(/\s+/g, ' ');
      if (!name) return false;
      if (session.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        say(`${name} is already in this session`);
        return false;
      }
      update((s) => {
        s.players.push({ id: newId(), name, active: true, joinedAt: s.matches.length });
        settle(s, Date.now(), edit);
      });
      return true;
    },
    setActive(pid: string, active: boolean) {
      update((s) => {
        s.players.find((p) => p.id === pid)!.active = active;
        if (active) settle(s, Date.now(), edit);
      });
    },
    removePlayer(pid: string) {
      update((s) => {
        s.players = s.players.filter((p) => p.id !== pid);
      });
    },
    addCourt() {
      update((s) => {
        s.courts.push({ a: null, b: null, startedAt: null });
      });
    },
    removeCourt() {
      const last = session.courts[session.courts.length - 1];
      if (session.courts.length <= 1) return;
      if (!isEmpty(last)) return say(`Court ${session.courts.length} is in use`);
      setEdit(null);
      update((s) => {
        s.courts.pop();
      });
    },
    setTarget(n: number) {
      if (!Number.isFinite(n) || n < 1 || n > 99) return;
      update((s) => {
        s.target = Math.round(n);
      });
    },
    rename(name: string) {
      if (name.trim()) update((s) => void (s.name = name.trim()));
    },
    flipWinner(mid: string) {
      update((s) => {
        const m = s.matches.find((x) => x.id === mid)!;
        m.winner = m.winner === m.a ? m.b : m.a;
      });
    },
    deleteMatch(mid: string) {
      update((s) => {
        s.matches = s.matches.filter((x) => x.id !== mid);
      });
    },
  };

  return (
    <div class="app">
      <header class="top">
        <div class="title">{session.name}</div>
        <button class="btn small" onClick={() => setTab('menu')}>
          To {session.target}
        </button>
        <button class="btn small" onClick={undo}>
          ↶ Undo
        </button>
      </header>

      <main class="main">
        {tab === 'courts' && <CourtsView s={session} edit={edit} now={now} act={actions} nameOf={nameOf} face={face} onFace={rotateAvatar} />}
        {tab === 'table' && <TableView s={session} face={face} onFace={rotateAvatar} />}
        {tab === 'history' && <HistoryView s={session} act={actions} nameOf={nameOf} />}
        {tab === 'menu' && (
          <MenuView
            data={data}
            s={session}
            act={actions}
            onReplace={replace}
            onEnd={endSession}
            say={say}
          />
        )}
      </main>

      <nav class="tabs">
        {(['courts', 'table', 'history', 'menu'] as Tab[]).map((t) => (
          <button key={t} class={`tab ${tab === t ? 'on' : ''}`} aria-current={tab === t} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </nav>

      {toast && (
        <div class="toast" key={toast.key} role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button class="btn small" onClick={undo}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type Actions = {
  win(ci: number, pid: string): void;
  start(ci: number, pair: Pair): void;
  pick(pid: string): void;
  unseat(ci: number, slot: 'a' | 'b'): void;
  toggleEdit(ci: number): void;
  addPlayer(name: string): boolean;
  setActive(pid: string, active: boolean): void;
  removePlayer(pid: string): void;
  addCourt(): void;
  removeCourt(): void;
  setTarget(n: number): void;
  rename(name: string): void;
  flipWinner(mid: string): void;
  deleteMatch(mid: string): void;
};
type NameOf = (id: string | null) => string;

type Face = (id: string | null) => ComponentChildren;
type SceneState = 'playing' | 'pending' | 'stopped';

/**
 * A player's name on a court. It always stays on one line: the stylesheet shrinks the text
 * to fit, using the number of characters passed in --n.
 */
const Name = ({ text }: { text: string }) => (
  <span class="nm" style={`--n:${Math.max(3, [...text].length)}`}>
    {text}
  </span>
);

/**
 * Small animation showing what a court is doing:
 * playing = rallies of random shots over the net (see rally.tsx), pending = the shuttle bouncing ready to serve,
 * stopped = the shuttle asleep on the floor.
 */
function Scene({ state }: { state: SceneState }) {
  return (
    <div class={`scene ${state}`} aria-hidden="true">
      <span class="net" />
      {state === 'playing' ? (
        <Rally />
      ) : (
        <span class="fly">
          <span class="arc">
            <Shuttle />
          </span>
        </span>
      )}
      {state === 'stopped' && (
        <span class="zzz">
          <i>z</i>
          <i>z</i>
          <i>z</i>
        </span>
      )}
    </div>
  );
}

function CourtsView(p: {
  s: Session;
  edit: number | null;
  now: number;
  act: Actions;
  nameOf: NameOf;
  face: Face;
  onFace: (id: string) => void;
}) {
  const { s, edit, now, act, nameOf } = p;
  const st = computeStats(s);
  const pairs = suggestPairs(s);
  // Empty courts take the first suggestions; what is left is the "up next" preview.
  const suggestionFor = new Map<number, Pair>();
  s.courts.forEach((c, i) => {
    if (isEmpty(c) && edit !== i && pairs.length) suggestionFor.set(i, pairs.shift()!);
  });
  const onBench = bench(s).sort((x, y) => waited(s, st, y) - waited(s, st, x));
  const resting = s.players.filter((pl) => !pl.active);
  const played = (id: string) => (st.games.get(id) ?? 0) > 0;
  const [name, setName] = useState('');
  const input = useRef<HTMLInputElement>(null);

  /**
   * Badge for a player who is still on the court they just played on: the winner staying on
   * (with their run of wins), or the player kept on because the bench was short.
   */
  const stayBadge = (ci: number, id: string): Badge | null => {
    let lastHere = -1;
    for (let k = s.matches.length - 1; k >= 0 && lastHere < 0; k--) if (s.matches[k].court === ci) lastHere = k;
    // Not someone staying on: the only badge left is for a player yet to play their first match.
    if (lastHere < 0 || st.lastIdx.get(id) !== lastHere) return (st.games.get(id) ?? 0) === 0 ? { kind: 'spark' } : null;
    let streak = 0;
    for (let k = s.matches.length - 1; k >= 0; k--) {
      const m = s.matches[k];
      if (m.a !== id && m.b !== id) continue;
      if (m.winner !== id) break;
      streak++;
    }
    if (streak === 0) return { kind: 'loop' };
    return streak > 1 ? { kind: 'flame', n: streak } : { kind: 'crown' };
  };

  return (
    <div class="courts-view">
      <section class="courts">
        {s.courts.map((c, i) => (
          <CourtCard
            key={i}
            i={i}
            c={c}
            target={s.target}
            suggestion={suggestionFor.get(i)}
            editing={edit === i}
            badge={(id) => stayBadge(i, id)}
            face={p.face}
            now={now}
            act={act}
            nameOf={nameOf}
          />
        ))}
        <button class="add-court" onClick={act.addCourt}>
          + Add court
        </button>
      </section>

      <aside class="side">
        {pairs.length > 0 && (
          <div>
            <div class="label">Up next</div>
            <div class="chips">
              {pairs.slice(0, 3).map((pr) => (
                <span class="next" key={pr.join()}>
                  {nameOf(pr[0])} vs {nameOf(pr[1])}
                </span>
              ))}
            </div>
          </div>
        )}

        <div>
          <div class="label">
            {onBench.length ? 'Bench · tap a player to put them on a court' : 'Bench is empty'}
          </div>
          <div class="chips">
            {onBench.map((id) => (
              <span class={`chip ${played(id) && waited(s, st, id) === 0 ? "just" : ""}`} key={id}>
                <button class="chip-face" aria-label={`Change avatar for ${nameOf(id)}`} onClick={() => p.onFace(id)}>
                  {p.face(id)}
                </button>
                <button class="chip-main" onClick={() => act.pick(id)}>
                  <span class="chip-name">{nameOf(id)}</span>
                  <span class="chip-wait">
                    {played(id) ? `waited ${waited(s, st, id)}` : 'new'} · {st.games.get(id) ?? 0} played
                  </span>
                </button>
                <button class="chip-side" aria-label={`Rest ${nameOf(id)}`} onClick={() => act.setActive(id, false)}>
                  Rest
                </button>
              </span>
            ))}
            {resting.map((pl) => (
              <span class="chip off" key={pl.id}>
                <button class="chip-face" aria-label={`Change avatar for ${pl.name}`} onClick={() => p.onFace(pl.id)}>
                  {p.face(pl.id)}
                </button>
                <button class="chip-main" onClick={() => act.setActive(pl.id, true)}>
                  <span class="chip-name">{pl.name}</span>
                  <span class="chip-wait">resting · tap to return</span>
                </button>
                {!played(pl.id) && (
                  <button class="chip-side" aria-label={`Remove ${pl.name}`} onClick={() => act.removePlayer(pl.id)}>
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>

        <form
          class="add"
          onSubmit={(e) => {
            e.preventDefault();
            if (act.addPlayer(name)) setName('');
            input.current?.focus();
          }}
        >
          <input
            ref={input}
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
            placeholder="Add player name"
            aria-label="Add player name"
            enterkeyhint="done"
            autocomplete="off"
            autocapitalize="words"
            maxLength={24}
          />
          <button class="btn solid" type="submit" aria-label="Add player">
            +
          </button>
        </form>
      </aside>
    </div>
  );
}

function CourtCard(p: {
  i: number;
  c: Court;
  target: number;
  suggestion?: Pair;
  editing: boolean;
  badge: (id: string) => Badge | null;
  face: Face;
  now: number;
  act: Actions;
  nameOf: NameOf;
}) {
  const { i, c, suggestion, editing, now, act, nameOf } = p;
  /** The avatar with its badge sticker on the corner. Pass a badge to override the usual one, or null for none. */
  const faceOf = (id: string, badge: Badge | null | undefined = p.badge(id)) => (
    <span class="face">
      {p.face(id)}
      {badge && <Sticker badge={badge} />}
    </span>
  );
  /** A suggested player is not on court yet, so only the first-match badge applies. */
  const suggestedFace = (id: string) => {
    const b = p.badge(id);
    return faceOf(id, b?.kind === 'spark' ? b : null);
  };
  const playing = isFull(c) && !editing;
  const fresh = playing && c.startedAt !== null && now - c.startedAt < FRESH_MS;
  const status = editing
    ? 'pick players'
    : playing
      ? `${fresh ? 'new match' : 'playing'} · ${clock(now - (c.startedAt ?? now))}`
      : isEmpty(c)
        ? 'free'
        : 'waiting for a player';

  // Winner tap: show the result on the court for a moment, then record it and bring on the next pair.
  const [won, setWon] = useState<string | null>(null);
  const latest = useRef(act);
  latest.current = act; // the delayed call must use the newest actions, not the ones from tap time
  const tapWinner = (id: string) => {
    if (won) return;
    setWon(id);
    haptic('success');
    setTimeout(() => {
      latest.current.win(i, id);
      setWon(null);
    }, WIN_SHOW_MS);
  };

  // Each seat is keyed by player, so a newly arrived player animates in and one who stays on does not.
  const slot = (id: string | null, which: 'a' | 'b') => {
    if (playing && id)
      return (
        <button
          key={id}
          class={`win ${won === id ? 'won' : won ? 'lost' : ''}`}
          onClick={() => tapWinner(id)}
          aria-label={`${nameOf(id)} won on court ${i + 1}`}
        >
          {faceOf(id, won === id ? { kind: 'trophy' } : won ? null : undefined)}
          <span class="who">
            <Name text={nameOf(id)} />
          </span>
        </button>
      );
    if (id)
      return editing ? (
        <button key={id} class="seat" onClick={() => act.unseat(i, which)} aria-label={`Take ${nameOf(id)} off court ${i + 1}`}>
          {faceOf(id)}
          <span class="who">
            <Name text={nameOf(id)} />
          </span>
          <small>✕</small>
        </button>
      ) : (
        <div key={id} class="seat">
          {faceOf(id)}
          <span class="who">
            <Name text={nameOf(id)} />
          </span>
        </div>
      );
    return (
      <div key={`hole-${which}`} class="seat hole">
        {editing ? 'Tap a bench player' : 'Next free player'}
      </div>
    );
  };

  return (
    <div class={`court ${fresh ? 'fresh' : ''} ${editing ? 'editing' : ''} ${!playing && !editing && suggestion ? 'ready' : ''}`}>
      <div class="court-head">
        <span>
          Court {i + 1} · {status}
        </span>
        <button class="link" onClick={() => act.toggleEdit(i)}>
          {editing ? 'Done' : isEmpty(c) ? 'Pick' : 'Change'}
        </button>
      </div>

      <Scene state={playing ? 'playing' : isEmpty(c) && !editing && !suggestion ? 'stopped' : 'pending'} />

      {isEmpty(c) && !editing ? (
        suggestion ? (
          <>
            <div class="pair">
              <div key={suggestion[0]} class="seat">
                {suggestedFace(suggestion[0])}
                <span class="who">
                  <Name text={nameOf(suggestion[0])} />
                </span>
              </div>
              <div key={suggestion[1]} class="seat">
                {suggestedFace(suggestion[1])}
                <span class="who">
                  <Name text={nameOf(suggestion[1])} />
                </span>
              </div>
            </div>
            <button class="start" onClick={() => act.start(i, suggestion)}>
              ▶ Start
            </button>
          </>
        ) : (
          <div class="empty-note">Needs two free players</div>
        )
      ) : (
        <>
          <div class="pair">
            {slot(c.a, 'a')}
            {slot(c.b, 'b')}
          </div>
          {playing && <div class="hint">Tap the winner</div>}
        </>
      )}
    </div>
  );
}

function TableView({ s, face, onFace }: { s: Session; face: Face; onFace: (id: string) => void }) {
  const st: Stats = computeStats(s);
  const players = [...s.players].sort(
    (x, y) => (st.wins.get(y.id) ?? 0) - (st.wins.get(x.id) ?? 0) || (st.games.get(x.id) ?? 0) - (st.games.get(y.id) ?? 0),
  );
  const total = (s.players.length * (s.players.length - 1)) / 2;
  let met = 0;
  for (let i = 0; i < s.players.length; i++)
    for (let j = i + 1; j < s.players.length; j++) if (st.meets.get(pairKey(s.players[i].id, s.players[j].id))) met++;

  if (!s.players.length) return <p class="note">Add players on the Courts tab to see the table.</p>;
  return (
    <div class="page">
      <h2>Standings</h2>
      <table class="standings">
        <thead>
          <tr>
            <th>Player</th>
            <th>Played</th>
            <th>Won</th>
            <th>Lost</th>
          </tr>
        </thead>
        <tbody>
          {players.map((pl) => {
            const g = st.games.get(pl.id) ?? 0;
            const w = st.wins.get(pl.id) ?? 0;
            return (
              <tr key={pl.id}>
                <td>
                  <button class="face-btn" aria-label={`Change avatar for ${pl.name}`} onClick={() => onFace(pl.id)}>
                    {face(pl.id)}
                  </button>
                  {pl.name}
                </td>
                <td>{g}</td>
                <td>{w}</td>
                <td>{g - w}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>
        Who has played whom · {met} of {total} pairings
      </h2>
      <div class="scroll-x">
        <table class="matrix">
          <thead>
            <tr>
              <th></th>
              {s.players.map((pl) => (
                <th key={pl.id}>{pl.name.slice(0, 4)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.players.map((row) => (
              <tr key={row.id}>
                <th>{row.name}</th>
                {s.players.map((col) => {
                  if (row.id === col.id)
                    return (
                      <td key={col.id} class="self">
                        ·
                      </td>
                    );
                  const n = st.meets.get(pairKey(row.id, col.id)) ?? 0;
                  return (
                    <td key={col.id} class={n ? '' : 'todo'}>
                      {n || '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="note">Yellow dashes are pairings that have not been played yet.</p>
    </div>
  );
}

function HistoryView({ s, act, nameOf }: { s: Session; act: Actions; nameOf: NameOf }) {
  if (!s.matches.length) return <p class="note">No finished matches yet.</p>;
  return (
    <div class="page">
      <h2>{s.matches.length === 1 ? "1 match" : `${s.matches.length} matches`}</h2>
      <ul class="history">
        {s.matches
          .map((m, i) => ({ m, i }))
          .reverse()
          .map(({ m, i }) => {
            const loser = m.winner === m.a ? m.b : m.a;
            return (
              <li key={m.id}>
                <div>
                  <div class="h-main">
                    <b>{nameOf(m.winner)}</b> beat {nameOf(loser)}
                  </div>
                  <div class="h-sub">
                    #{i + 1} · Court {m.court + 1} · to {m.target} · {Math.max(1, Math.round((m.endedAt - m.startedAt) / 60000))} min
                  </div>
                </div>
                <div class="h-actions">
                  <button class="btn small" onClick={() => act.flipWinner(m.id)}>
                    Swap winner
                  </button>
                  <button class="btn small danger" onClick={() => act.deleteMatch(m.id)}>
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

function ImportButton({ onImport, say }: { onImport: (d: AppData) => void; say?: (t: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button class="btn" onClick={() => file.current?.click()}>
        Import JSON
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const el = e.target as HTMLInputElement;
          const f = el.files?.[0];
          el.value = '';
          if (!f) return;
          const d = parseData(await f.text());
          if (!d) return say ? say('That file is not a Badminton4Fun export') : alert('That file is not a Badminton4Fun export');
          if (confirm('Replace all data on this device with the imported file?')) onImport(d);
        }}
      />
    </>
  );
}

function MenuView(p: {
  data: AppData;
  s: Session;
  act: Actions;
  onReplace: (d: AppData) => void;
  onEnd: () => void;
  say: (t: string) => void;
}) {
  const { data, s, act, onReplace, onEnd, say } = p;
  return (
    <div class="page">
      <h2>Play to</h2>
      <div class="row">
        {TARGETS.map((t) => (
          <button key={t} class={`btn ${s.target === t ? 'solid' : ''}`} aria-pressed={s.target === t} onClick={() => act.setTarget(t)}>
            {t}
          </button>
        ))}
        <input
          class="num"
          type="number"
          inputMode="numeric"
          min={1}
          max={99}
          aria-label="Custom count"
          value={s.target}
          onChange={(e) => act.setTarget(Number((e.target as HTMLInputElement).value))}
        />
      </div>
      <p class="note">Applies to matches finished from now on.</p>

      <h2>Courts</h2>
      <div class="row">
        <button class="btn" onClick={act.removeCourt} aria-label="Remove a court">
          −
        </button>
        <span class="big">{s.courts.length}</span>
        <button class="btn" onClick={act.addCourt} aria-label="Add a court">
          +
        </button>
      </div>

      <h2>Session name</h2>
      <input class="text" value={s.name} maxLength={40} aria-label="Session name" onChange={(e) => act.rename((e.target as HTMLInputElement).value)} />

      <h2>Finish</h2>
      <button class="btn end" onClick={onEnd}>
        End session
      </button>
      <p class="note">
        Ending keeps everything. From the home screen you can continue this session later or begin a new one.
      </p>

      <h2>Backup</h2>
      <div class="row">
        <button class="btn" onClick={() => exportJson(data)}>
          Export JSON
        </button>
        <ImportButton onImport={onReplace} say={say} />
      </div>
      <p class="note">
        Everything is stored only on this device. Clearing the browser's data deletes it, so export a backup now and then.
      </p>

      <h2>Badges</h2>
      <ul class="legend">
        {BADGE_ORDER.map((kind) => (
          <li key={kind}>
            <Sticker badge={kind === 'flame' ? { kind, n: 2 } : { kind }} />
            <span>{kind === 'flame' ? 'Wins in a row, with the count' : BADGE_MEANING[kind]}</span>
          </li>
        ))}
      </ul>
      <p class="note">A badge sits on the corner of a player's avatar while they are on a court.</p>

      <h2>Animations</h2>
      <MotionToggle />

      <h2>Haptic feedback</h2>
      <HapticsToggle />
      <p class="note">
        A short vibration on every tap, and a stronger one for a winner, a new match and Undo. Needs an Android phone, or an
        iPhone on iOS 18 or later.
      </p>

      <h2>Avatars</h2>
      <p class="note">
        Tap a player's avatar on the bench or in the Table tab to switch to another one. A name keeps its avatar in every
        session. Avatars are the "Fun Emoji" set by Davis Uche (CC BY 4.0), drawn on this device by DiceBear.
      </p>

      <h2>Install</h2>
      <p class="note">
        iPhone: open in Safari, tap Share, then "Add to Home Screen". Android: open the browser menu, then "Install app" or
        "Add to Home screen". Once installed it works without a connection.
      </p>
    </div>
  );
}

function MotionToggle() {
  const [choice, setChoice] = useState<MotionChoice>(motionChoice);
  const set = (v: MotionChoice) => {
    setMotionChoice(v);
    setChoice(v);
  };
  const labels: [MotionChoice, string][] = [
    ['auto', 'Auto'],
    ['on', 'On'],
    ['off', 'Off'],
  ];
  return (
    <>
      <div class="row">
        {labels.map(([v, label]) => (
          <button key={v} class={`btn ${choice === v ? 'solid' : ''}`} aria-pressed={choice === v} onClick={() => set(v)}>
            {label}
          </button>
        ))}
      </div>
      <p class="note">
        {deviceReducesMotion()
          ? 'This device is set to reduce motion (on Windows: "Animation effects" is off), so Auto shows still pictures. Choose On to animate anyway.'
          : 'Auto follows the device: it animates unless the device is set to reduce motion.'}
      </p>
    </>
  );
}

function HapticsToggle() {
  const [on, setOn] = useState(hapticsOn);
  const set = (v: boolean) => {
    setHaptics(v);
    setOn(v);
  };
  return (
    <div class="row">
      <button class={`btn ${on ? 'solid' : ''}`} aria-pressed={on} onClick={() => set(true)}>
        On
      </button>
      <button class={`btn ${on ? '' : 'solid'}`} aria-pressed={!on} onClick={() => set(false)}>
        Off
      </button>
    </div>
  );
}

/** One-line result of a session: who won the most matches. */
function leader(s: Session): string {
  const st = computeStats(s);
  let best: string | null = null;
  for (const pl of s.players) {
    const w = st.wins.get(pl.id) ?? 0;
    if (w > 0 && (best === null || w > (st.wins.get(best) ?? 0))) best = pl.id;
  }
  if (!best) return '';
  const w = st.wins.get(best)!;
  return ` · most wins: ${s.players.find((pl) => pl.id === best)!.name} (${w})`;
}

function Home(p: {
  data: AppData;
  onCreate: (name: string, courts: number, target: number, players: string[]) => void;
  onContinue: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: (d: AppData) => void;
}) {
  const { data } = p;
  const sessions = [...data.sessions].reverse();
  const last = sessions[0];
  const [name, setName] = useState(defaultName);
  const [courts, setCourts] = useState(last?.courts.length ?? 1);
  const [target, setTarget] = useState(last?.target ?? 21);
  const [keep, setKeep] = useState(true);
  const lastPlayers = last ? last.players.filter((pl) => pl.active).map((pl) => pl.name) : [];

  const remove = (s: Session) => {
    if (confirm(`Delete "${s.name}" and its ${s.matches.length} matches? This cannot be undone.`)) p.onDelete(s.id);
  };

  return (
    <div class="app">
      <main class="main">
        <div class="page setup">
          <h1>Badminton4Fun</h1>
          <p class="note">Singles sessions where everyone meets everyone, with a rest in between.</p>

          {sessions.length > 0 && (
            <>
              <h2>Your sessions</h2>
              <ul class="history">
                {sessions.map((s, i) => (
                  <li key={s.id}>
                    <div>
                      <div class="h-main">{s.name}</div>
                      <div class="h-sub">
                        {new Date(s.createdAt).toLocaleDateString()} · {s.players.length} players · {s.matches.length}{' '}
                        {s.matches.length === 1 ? 'match' : 'matches'}
                        {leader(s)}
                      </div>
                    </div>
                    <div class="h-actions">
                      <button class={`btn small ${i === 0 ? 'solid' : ''}`} onClick={() => p.onContinue(s.id)}>
                        Continue
                      </button>
                      <button class="btn small danger" onClick={() => remove(s)}>
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h2>{sessions.length ? 'New session' : 'Session name'}</h2>
          <input class="text" value={name} maxLength={40} aria-label="Session name" onInput={(e) => setName((e.target as HTMLInputElement).value)} />

          <h2>Courts</h2>
          <div class="row">
            <button class="btn" onClick={() => setCourts(Math.max(1, courts - 1))} aria-label="Fewer courts">
              −
            </button>
            <span class="big">{courts}</span>
            <button class="btn" onClick={() => setCourts(Math.min(12, courts + 1))} aria-label="More courts">
              +
            </button>
          </div>

          <h2>Play to</h2>
          <div class="row">
            {TARGETS.map((t) => (
              <button key={t} class={`btn ${target === t ? 'solid' : ''}`} aria-pressed={target === t} onClick={() => setTarget(t)}>
                {t}
              </button>
            ))}
          </div>

          {lastPlayers.length > 0 && (
            <label class="check">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep((e.target as HTMLInputElement).checked)} />
              <span>
                Start with the {lastPlayers.length} players from "{last.name}"
              </span>
            </label>
          )}

          <button class="start wide" onClick={() => p.onCreate(name.trim() || defaultName(), courts, target, keep ? lastPlayers : [])}>
            Start new session
          </button>

          <div class="row center">
            {sessions.length > 0 && (
              <button class="btn" onClick={() => exportJson(data)}>
                Export JSON
              </button>
            )}
            <ImportButton onImport={p.onImport} />
          </div>
        </div>
      </main>
    </div>
  );
}
