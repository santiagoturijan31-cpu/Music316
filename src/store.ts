import { useSyncExternalStore } from 'react';
import * as FS from 'expo-file-system/legacy';

export type Song = {
  id: string;
  title: string;
  artists: string[]; // una canción con varios artistas aparece en cada uno
  file: string; // nombre de archivo dentro de documentDirectory/songs
  cover?: string; // nombre de archivo dentro de documentDirectory/covers
  added: number;
};
export type Playlist = { id: string; name: string; photo?: string; main: boolean; songs: string[]; created: number };
export type Repeat = 'off' | 'all' | 'one';
export type Data = {
  songs: Song[];
  lists: Playlist[];
  queue: string[]; // Mi lista: SOLO canciones que el usuario agregó deslizando (van sonando después de la actual)
  ctx: string[]; // contexto de reproducción (la playlist/artista que se está reproduciendo)
  cIndex: number; // posición dentro de ctx
  cur: string | null; // id de la canción actual
  plays: Record<string, number>;
  artistPhotos: Record<string, string>; // artista -> archivo en /photos
  shuffle: boolean;
  repeat: Repeat;
  crossfade: number; // segundos, 0 = apagado
};

export const DIRS = {
  songs: FS.documentDirectory + 'songs/',
  covers: FS.documentDirectory + 'covers/',
  photos: FS.documentDirectory + 'photos/',
};
const DB = FS.documentDirectory + 'music316.json';

export const songUri = (s: Song) => DIRS.songs + s.file;
export const coverUri = (s?: Song) => (s?.cover ? DIRS.covers + s.cover : undefined);
export const photoUri = (f?: string) => (f ? DIRS.photos + f : undefined);

export function createStore<T>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(p: Partial<T> | ((s: T) => Partial<T>)) {
      state = { ...state, ...(typeof p === 'function' ? p(state) : p) };
      subs.forEach((f) => f());
    },
    sub(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state),
  };
}

const empty: Data = {
  songs: [], lists: [], queue: [], ctx: [], cIndex: -1, cur: null, plays: {}, artistPhotos: {},
  shuffle: false, repeat: 'off', crossfade: 0,
};
export const data = createStore<Data>(empty);
export const useData = data.use;

// Estado rápido del reproductor (se actualiza 4 veces por segundo)
export const player = createStore({ playing: false, pos: 0, dur: 0, loaded: false });
export const usePlayer = player.use;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
data.sub(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    FS.writeAsStringAsync(DB, JSON.stringify(data.get())).catch(() => {});
  }, 400);
});

export async function loadData() {
  for (const d of Object.values(DIRS)) {
    const i = await FS.getInfoAsync(d);
    if (!i.exists) await FS.makeDirectoryAsync(d, { intermediates: true });
  }
  try {
    const i = await FS.getInfoAsync(DB);
    if (i.exists) {
      const j = JSON.parse(await FS.readAsStringAsync(DB));
      if (j.ctx === undefined) {
        // migración del formato anterior: la "cola" era todo el contexto
        const q: string[] = j.queue || [];
        j.ctx = q;
        j.cIndex = j.qIndex ?? -1;
        j.cur = q[j.qIndex] ?? null;
        j.queue = [];
      }
      delete j.qIndex;
      delete j.rate;
      data.set({ ...empty, ...j });
    }
  } catch {}
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function songsOf(d: Data, ids: string[]): Song[] {
  const m = new Map(d.songs.map((s) => [s.id, s]));
  return ids.map((i) => m.get(i)).filter(Boolean) as Song[];
}

/** Un invitado solo cuenta para un artista si esa canción (con el invitado) se escuchó al menos esto. */
export const GUEST_MIN_PLAYS = 5;

/** Artista -> canciones. El artista principal (el primero) siempre; los invitados solo si escuchas mucho esa canción. */
export function artistIndex(d: Data) {
  const m = new Map<string, Song[]>();
  for (const s of d.songs) {
    s.artists.forEach((a, i) => {
      if (i > 0 && (d.plays[s.id] || 0) < GUEST_MIN_PLAYS) return;
      const arr = m.get(a);
      if (arr) arr.push(s);
      else m.set(a, [s]);
    });
  }
  return m;
}

/** Artistas que más escuchas. Si todavía no hay reproducciones, se ordena por cantidad de canciones. */
export function topArtists(d: Data, n = 12) {
  const all = [...artistIndex(d).entries()].map(([name, songs]) => ({
    name,
    songs,
    score: songs.reduce((t, s) => t + (d.plays[s.id] || 0), 0),
  }));
  const played = all.filter((a) => a.score > 0);
  if (played.length) return played.sort((a, b) => b.score - a.score || b.songs.length - a.songs.length || a.name.localeCompare(b.name)).slice(0, n);
  return all.sort((a, b) => b.songs.length - a.songs.length || a.name.localeCompare(b.name)).slice(0, n);
}

export async function removeSong(id: string) {
  const s = data.get().songs.find((x) => x.id === id);
  if (!s) return;
  data.set((d) => {
    const ri = d.ctx.indexOf(id);
    return {
      songs: d.songs.filter((x) => x.id !== id),
      lists: d.lists.map((l) => ({ ...l, songs: l.songs.filter((x) => x !== id) })),
      queue: d.queue.filter((q) => q !== id),
      ctx: d.ctx.filter((q) => q !== id),
      cIndex: ri >= 0 && ri <= d.cIndex ? d.cIndex - 1 : d.cIndex,
      cur: d.cur === id ? null : d.cur,
    };
  });
  FS.deleteAsync(songUri(s), { idempotent: true }).catch(() => {});
  if (s.cover) FS.deleteAsync(DIRS.covers + s.cover, { idempotent: true }).catch(() => {});
}
