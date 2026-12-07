import * as FS from 'expo-file-system/legacy';
import { data, DIRS, norm, uid } from './store';

/**
 * Foto automática de artista (Deezer, API pública sin llave).
 * - Solo se busca si el artista NO tiene foto (nunca pisa una que tú elegiste).
 * - Si no hay internet no se marca como "intentado", así se reintenta después.
 * - Si no se encuentra, se vuelve a intentar a la semana.
 */
const RETRY_MS = 7 * 24 * 3600 * 1000;
const queue: string[] = [];
const pending = new Set<string>();
let running = false;

export function ensureArtistPhoto(name: string) {
  const d = data.get();
  if (!name || norm(name) === 'desconocido' || d.artistPhotos[name] || pending.has(name)) return;
  const t = d.artistTried[name];
  if (t && Date.now() - t < RETRY_MS) return;
  pending.add(name);
  queue.push(name);
  run();
}

async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const n = queue.shift()!;
    try {
      await fetchOne(n);
    } catch {}
    pending.delete(n);
  }
  running = false;
}

async function fetchOne(name: string) {
  let res: Response;
  try {
    res = await fetch('https://api.deezer.com/search/artist?limit=5&q=' + encodeURIComponent(name));
  } catch {
    return; // sin internet: se reintenta más tarde
  }
  if (!res.ok) return;
  const j: any = await res.json();
  const want = norm(name);
  const list: any[] = Array.isArray(j?.data) ? j.data : [];
  // coincidencia exacta de nombre; si no, un nombre que contenga al otro (p. ej. "Silvio Rodríguez" vs "Silvio Rodriguez Dominguez")
  const hit = list.find((a) => norm(a?.name || '') === want) ?? list.find((a) => { const k = norm(a?.name || ''); return !!k && (k.includes(want) || want.includes(k)); });
  const url: string | undefined = hit?.picture_xl || hit?.picture_big || hit?.picture_medium;
  const mark = () => data.set((s) => ({ artistTried: { ...s.artistTried, [name]: Date.now() } }));
  if (!url || url.includes('/artist//')) return mark(); // Deezer devuelve una imagen vacía cuando no tiene foto
  const file = uid() + '.jpg';
  try {
    const r = await FS.downloadAsync(url, DIRS.photos + file);
    if (r.status !== 200) {
      FS.deleteAsync(DIRS.photos + file, { idempotent: true }).catch(() => {});
      return mark();
    }
  } catch {
    return;
  }
  if (data.get().artistPhotos[name]) {
    // mientras tanto el usuario eligió una foto: se respeta la suya
    FS.deleteAsync(DIRS.photos + file, { idempotent: true }).catch(() => {});
    return;
  }
  data.set((s) => ({ artistPhotos: { ...s.artistPhotos, [name]: file }, artistTried: { ...s.artistTried, [name]: Date.now() } }));
}
