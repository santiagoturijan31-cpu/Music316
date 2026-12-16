import { useSyncExternalStore } from 'react';
import * as FS from 'expo-file-system/legacy';

export type Song = {
  id: string;
  title: string;
  artists: string[]; // una canción con varios artistas aparece en cada uno
  file: string; // nombre de archivo dentro de documentDirectory/songs
  cover?: string; // nombre de archivo dentro de documentDirectory/covers
  added: number;
  album?: string; // etiqueta del álbum ('' = ya revisada y sin álbum; undefined = aún sin revisar)
  size?: number; // tamaño del archivo en bytes (sirve para detectar duplicados exactos)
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
  artistHits: Record<string, number>; // veces que abriste un artista desde el buscador
  artistTried: Record<string, number>; // artista -> última vez que se buscó su foto en internet
  shuffle: boolean;
  repeat: Repeat;
  crossfade: number; // segundos, 0 = apagado
  viz: 'off' | 'waves' | 'bars'; // ecualizador visual del reproductor
  eq: number[]; // ganancia en dB de las 5 bandas del menú del ecualizador (-12..12)
  eqPreset: string;
  lyricOffset: Record<string, number>; // ajuste de sincronía de la letra por canción (segundos)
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
  songs: [], lists: [], queue: [], ctx: [], cIndex: -1, cur: null, plays: {}, artistPhotos: {}, artistHits: {}, artistTried: {},
  shuffle: false, repeat: 'off', crossfade: 0, viz: 'off', eq: [0, 0, 0, 0, 0], eqPreset: 'Plano', lyricOffset: {},
};
export const data = createStore<Data>(empty);
export const useData = data.use;

// Estado de la interfaz que comparten pantallas distintas (p. ej. "el reproductor está abierto")
export const ui = createStore({ playerOpen: false });
export const useUI = ui.use;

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

/** Texto en minúsculas, sin acentos ni símbolos: sirve para comparar nombres. */
export const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Artista -> canciones. El artista principal (el primero) siempre; los invitados solo si escuchas mucho esa canción. */
export function artistIndex(d: Data, everyone = false) {
  const m = new Map<string, Song[]>();
  for (const s of d.songs) {
    s.artists.forEach((a, i) => {
      if (!everyone && i > 0 && (d.plays[s.id] || 0) < GUEST_MIN_PLAYS) return;
      const arr = m.get(a);
      if (arr) arr.push(s);
      else m.set(a, [s]);
    });
  }
  return m;
}

// Peso de cada señal para saber qué artistas son "más escuchados"
const W_PLAY = 1; // cada reproducción de una de sus canciones
const W_LIST = 4; // cada canción suya metida en una playlist de Biblioteca
const W_SEARCH = 10; // cada vez que lo buscas y lo abres

/**
 * Puntaje de cada artista: lo que escuchas + lo que pones en playlists + lo que buscas directamente.
 * Un artista sin ninguna de esas señales NO aparece (nada aleatorio).
 */
export function artistScores(d: Data) {
  const inLists = new Map<string, number>();
  for (const l of d.lists) if (!l.main) for (const id of l.songs) inLists.set(id, (inLists.get(id) || 0) + 1);
  const out = new Map<string, { name: string; songs: Song[]; score: number }>();
  for (const [name, songs] of artistIndex(d)) {
    let score = (d.artistHits[name] || 0) * W_SEARCH;
    for (const s of songs) score += (d.plays[s.id] || 0) * W_PLAY + (inLists.get(s.id) || 0) * W_LIST;
    out.set(name, { name, songs, score });
  }
  return out;
}

export function topArtists(d: Data, n = 12) {
  return [...artistScores(d).values()]
    .filter((a) => a.score > 0 && norm(a.name) !== 'desconocido')
    .sort((a, b) => b.score - a.score || b.songs.length - a.songs.length || a.name.localeCompare(b.name))
    .slice(0, n);
}

/** Buscador de artistas: todos los que existen en tu música (incluidos invitados), mejores coincidencias primero. */
export function searchArtists(d: Data, q: string, n = 40) {
  const w = norm(q);
  if (!w) return [];
  const scores = artistScores(d);
  const res: { name: string; songs: Song[]; score: number }[] = [];
  for (const [name, songs] of artistIndex(d, true)) {
    const k = norm(name);
    if (!k.includes(w)) continue;
    res.push({ name, songs, score: (scores.get(name)?.score || 0) + (k.startsWith(w) ? 1000 : 0) });
  }
  return res.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, n);
}

export const bumpArtistHit = (name: string) =>
  data.set((s) => ({ artistHits: { ...s.artistHits, [name]: (s.artistHits[name] || 0) + 1 } }));

export type Album = { key: string; name: string; artist: string; songs: Song[] };

/** Álbumes armados solos a partir de la etiqueta de álbum de cada mp3. */
export function albumIndex(d: Data) {
  const m = new Map<string, Album>();
  for (const s of d.songs) {
    const name = (s.album || '').trim();
    if (!name) continue;
    const key = norm(name) + '|' + norm(s.artists[0] || '');
    const a = m.get(key);
    if (a) a.songs.push(s);
    else m.set(key, { key, name, artist: s.artists[0] || '', songs: [s] });
  }
  return m;
}

/** Buscador de álbumes: por nombre del álbum o del artista. */
export function searchAlbums(d: Data, q: string, n = 30) {
  const w = norm(q);
  if (!w) return [];
  const rank = (a: Album) => (norm(a.name).startsWith(w) ? 0 : norm(a.name).includes(w) ? 1 : 2);
  return [...albumIndex(d).values()]
    .filter((a) => norm(a.name).includes(w) || norm(a.artist).includes(w))
    .sort((a, b) => rank(a) - rank(b) || b.songs.length - a.songs.length || a.name.localeCompare(b.name))
    .slice(0, n);
}

/** Título "limpio" para comparar: sin paréntesis/corchetes, sin "feat…", sin símbolos. */
export function cleanTitle(t: string) {
  return norm(t.replace(/[(\[][^)\]]*[)\]]/g, ' ').replace(/\s(feat|ft)\.?\s.*$/i, ' '));
}

/** ¿Es la misma canción? Mismo archivo (tamaño) con nombre parecido, o mismo título limpio del mismo artista. */
export function sameSong(
  a: { title: string; artists: string[]; size?: number },
  b: { title: string; artists: string[]; size?: number },
  strict = false, // strict: "Desconocido" NO se toma como comodín (se usa antes de borrar archivos)
) {
  const ta = cleanTitle(a.title);
  const tb = cleanTitle(b.title);
  const aa = norm(a.artists[0] || '');
  const ab = norm(b.artists[0] || '');
  const artistOk = aa === ab || (!strict && (aa === 'desconocido' || ab === 'desconocido'));
  if (a.size && b.size && a.size === b.size && (artistOk || (ta && tb && (ta === tb || ta.includes(tb) || tb.includes(ta))))) return true;
  return !!ta && ta === tb && artistOk;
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
