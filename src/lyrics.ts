import { useEffect, useRef, useState } from 'react';
import * as FS from 'expo-file-system/legacy';
import { Song } from './store';

/**
 * Letras sincronizadas tipo karaoke (formato LRC) desde LRCLIB (https://lrclib.net, gratis y sin llave).
 * Se guardan en el teléfono la primera vez, así después funcionan sin internet.
 */
export type Line = { t: number; text: string };
export type Lyrics = { synced: Line[] | null; plain: string | null };

const DIR = FS.documentDirectory + 'lyrics2/'; // carpeta nueva: se vuelven a buscar las letras eligiendo la versión que mejor coincide con la duración
const BASE = 'https://lrclib.net/api/search';
const HEADERS = { 'Lrclib-Client': 'Music316 (https://github.com/santiagoturijan31-cpu/Music316)' };
const NONE_RETRY_MS = 3 * 24 * 3600 * 1000;

export function parseLrc(lrc: string): Line[] {
  const out: Line[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ t: parseInt(m[1], 10) * 60 + parseFloat(m[2]), text: text || '♪' });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Quita "(feat. …)", "[Official]" y similares para que la búsqueda acierte. */
const forSearch = (t: string) => t.replace(/[(\[][^)\]]*[)\]]/g, ' ').replace(/\s(feat|ft)\.?\s.*$/i, ' ').replace(/\s+/g, ' ').trim();

async function search(params: string): Promise<any[]> {
  const r = await fetch(BASE + '?' + params, { headers: HEADERS });
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}

async function fetchLyrics(song: Song, dur: number): Promise<Lyrics | null> {
  const title = forSearch(song.title);
  const artist = song.artists[0] && song.artists[0] !== 'Desconocido' ? song.artists[0] : '';
  let list = await search('track_name=' + encodeURIComponent(title) + (artist ? '&artist_name=' + encodeURIComponent(artist) : ''));
  if (!list.length) list = await search('q=' + encodeURIComponent((artist + ' ' + title).trim()));
  list = list.filter((x) => x && (x.syncedLyrics || x.plainLyrics) && !x.instrumental);
  if (!list.length) return null;
  // con la duración conocida, solo se consideran versiones parecidas (si no hay ninguna parecida, se usan todas)
  if (dur > 0) {
    const close = list.filter((x) => x.duration && Math.abs(x.duration - dur) <= 8);
    if (close.length) list = close;
  }
  const score = (x: any) => (x.syncedLyrics ? 0 : 1000) + (dur > 0 && x.duration ? Math.abs(x.duration - dur) : 0);
  const best = [...list].sort((a, b) => score(a) - score(b))[0];
  const synced = best.syncedLyrics ? parseLrc(best.syncedLyrics) : null;
  return { synced: synced && synced.length ? synced : null, plain: best.plainLyrics || null };
}

export async function loadLyrics(song: Song, dur: number): Promise<Lyrics | null> {
  const file = DIR + song.id + '.json';
  try {
    const i = await FS.getInfoAsync(file);
    if (i.exists) {
      const j = JSON.parse(await FS.readAsStringAsync(file));
      if (!j.none) return j as Lyrics;
      if (Date.now() - (j.at || 0) < NONE_RETRY_MS) return null;
    }
  } catch {}
  let res: Lyrics | null;
  try {
    res = await fetchLyrics(song, dur);
  } catch {
    return null; // sin internet: no se guarda nada para poder reintentar
  }
  try {
    const d = await FS.getInfoAsync(DIR);
    if (!d.exists) await FS.makeDirectoryAsync(DIR, { intermediates: true });
    await FS.writeAsStringAsync(file, JSON.stringify(res ?? { none: true, at: Date.now() }));
  } catch {}
  return res;
}

export type LyricsState = { id?: string; status: 'loading' | 'ok' | 'none'; lyrics: Lyrics | null };

export function useLyrics(song: Song | undefined, dur: number): LyricsState {
  const [st, setSt] = useState<LyricsState>({ status: 'loading', lyrics: null });
  const durRef = useRef(dur);
  durRef.current = dur;
  useEffect(() => {
    if (!song) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    setSt({ id: song.id, status: 'loading', lyrics: null });
    const t0 = Date.now();
    // se espera (máx. 2 s) a conocer la duración real para elegir la letra que de verdad corresponde a este archivo
    const go = () => {
      if (dead) return;
      if (durRef.current <= 0 && Date.now() - t0 < 2000) { timer = setTimeout(go, 150); return; }
      loadLyrics(song, durRef.current)
        .then((l) => { if (!dead) setSt({ id: song.id, status: l ? 'ok' : 'none', lyrics: l }); })
        .catch(() => { if (!dead) setSt({ id: song.id, status: 'none', lyrics: null }); });
    };
    go();
    return () => { dead = true; if (timer) clearTimeout(timer); };
  }, [song?.id]);
  return st;
}
