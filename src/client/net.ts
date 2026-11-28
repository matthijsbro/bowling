// The line to the server, for online play. Offline, none of this is touched.
import type { Ev, View } from '../shared/engine.ts';

export type Room = { team: string; lead: number; members: { name: string; online: boolean }[]; rules: string[]; you: number; game: View | null };
export type Account = { email: string; rules: string[]; games: { at: number; score: number; frames: number; mode: string; title: string }[] };
type Out = { t: 'create' | 'join'; team?: string; name: string; token: string } | { t: 'start'; length: 5 | 10 } | { t: 'ev'; ev: Ev } | { t: 'leave' } | { t: 'forget' } | { t: 'kick'; who: number };

let sock: WebSocket | null = null, rejoin: Out | null = null, wanted = false;
let onRoom: (r: Room) => void = () => {}, onError: (msg: string) => void = () => {};

// a random secret kept on this device: it is what lets you back into your seat after a reconnect
// the team this tab is in, so a reload (for instance after an update) goes back to it; a new visit does not
const team = (v?: string | null) => { try { if (v === null) sessionStorage.removeItem('sd.team'); else if (v) sessionStorage.setItem('sd.team', v); return sessionStorage.getItem('sd.team') ?? ''; } catch { return ''; } };
export const lastTeam = () => team();
export const token = () => {
  try { return (localStorage['sd.token'] ??= crypto.randomUUID()); } catch { return crypto.randomUUID(); }
};
/** The login API. Every call answers with the account, an error message, or nothing. */
export async function api(path: string, body?: unknown): Promise<{ account?: Account; error?: string }> {
  try {
    const r = await fetch(`/api/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    return r.ok ? { account: j.email ? j : undefined } : { error: j.error ?? 'Something went wrong.' };
  } catch { return { error: 'The server cannot be reached.' }; }
}
export const serverUp = () => fetch('/api/health').then((r) => r.ok && r.headers.get('content-type')?.includes('json') === true, () => false);

export function connect(first: Out, room: (r: Room) => void, error: (msg: string) => void) {
  onRoom = room; onError = error; rejoin = first; wanted = true;
  open();
}
function open() {
  sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  sock.onopen = () => {
    if (rejoin) sock!.send(JSON.stringify(rejoin));
    if (rejoin?.t === 'create') rejoin = null; // a dropped connection must not make a second team; the room message sets up the rejoin
  };
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.t === 'room') {
      rejoin = { t: 'join', team: msg.team, name: msg.members[msg.you].name, token: token() }; // after a drop, come back to the same seat
      team(msg.team);
      onRoom(msg);
    } else if (msg.t === 'error') { team(null); onError(msg.msg); } // the next room message sets it again
  };
  // busy (1013): wait longer before trying again. Closed for flooding (1008): stop.
  sock.onclose = (e) => { if (e.code === 1008) wanted = false; if (wanted && rejoin) setTimeout(open, e.code === 1013 ? 15000 : 2000); };
}
export const send = (msg: Out) => { if (sock?.readyState === WebSocket.OPEN) sock.send(JSON.stringify(msg)); };
export function leave() { wanted = false; team(null); send({ t: 'leave' }); sock?.close(); sock = null; }
