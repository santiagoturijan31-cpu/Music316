import * as FS from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { data, DIRS, Song, uid, songUri, sameSong } from './store';
import { bytesToB64, fromFilename, readTags, splitArtists } from './tags';

/** Abre el selector de archivos, copia al almacenamiento de la app y quita duplicados. Devuelve los ids nuevos. */
export async function importFiles(): Promise<string[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return [];
  const known: Song[] = [...data.get().songs]; // lo que ya hay + lo que se va agregando en este mismo lote
  const ids: string[] = [];
  const added: Song[] = [];
  for (const a of res.assets) {
    try {
      const tags = await readTags(a.uri);
      const fb = fromFilename(a.name);
      const title = tags.title || fb.title;
      const artists = splitArtists(tags.artist || fb.artist || 'Desconocido');
      let size = a.size;
      if (!size) {
        const i: any = await FS.getInfoAsync(a.uri);
        size = i?.size;
      }
      const dup = known.find((s) => sameSong({ title, artists, size }, s));
      if (dup) {
        // duplicada: no se agrega otra vez, pero sí se puede usar para la playlist
        ids.push(dup.id);
        FS.deleteAsync(a.uri, { idempotent: true }).catch(() => {});
        continue;
      }
      const id = uid();
      const ext = (a.name.match(/\.[^.]+$/) || ['.mp3'])[0];
      const file = id + ext;
      await FS.copyAsync({ from: a.uri, to: DIRS.songs + file });
      let cover: string | undefined;
      if (tags.picture && tags.picture.length > 500) {
        cover = id + '.jpg';
        await FS.writeAsStringAsync(DIRS.covers + cover, bytesToB64(tags.picture), { encoding: 'base64' });
      }
      FS.deleteAsync(a.uri, { idempotent: true }).catch(() => {});
      const song: Song = { id, title, artists, file, cover, added: Date.now(), album: (tags.album || '').trim(), size };
      added.push(song);
      known.push(song);
      ids.push(id);
    } catch {}
  }
  if (added.length) data.set((d) => ({ songs: [...d.songs, ...added] }));
  return ids;
}

let maintaining = false;

/**
 * Mantenimiento al abrir la app (una sola vez por canción):
 *  1) completa álbum y tamaño de las canciones que ya tenías,
 *  2) junta las canciones duplicadas en una sola (conserva la más antigua y arregla playlists, Mi lista y conteos).
 */
export async function maintainLibrary() {
  if (maintaining) return;
  maintaining = true;
  try {
    // 1) álbum / tamaño de canciones antiguas
    const todo = data.get().songs.filter((s) => s.album === undefined || s.size === undefined);
    const patch = new Map<string, Partial<Song>>();
    const flush = () => {
      if (!patch.size) return;
      const p = new Map(patch);
      patch.clear();
      data.set((d) => ({ songs: d.songs.map((s) => (p.has(s.id) ? { ...s, ...p.get(s.id) } : s)) }));
    };
    for (const s of todo) {
      const u: Partial<Song> = {};
      try {
        if (s.size === undefined) {
          const i: any = await FS.getInfoAsync(songUri(s));
          if (i?.exists && i.size) u.size = i.size;
        }
        if (s.album === undefined) u.album = ((await readTags(songUri(s))).album || '').trim();
      } catch {
        if (s.album === undefined) u.album = '';
      }
      patch.set(s.id, u);
      if (patch.size >= 15) flush();
      await new Promise((r) => setTimeout(r, 0)); // no bloquear la interfaz
    }
    flush();

    // 2) duplicados ya guardados
    const songs = [...data.get().songs].sort((a, b) => a.added - b.added);
    const keep: Song[] = [];
    const map = new Map<string, string>(); // id duplicado -> id que se conserva
    for (const s of songs) {
      const k = keep.find((x) => sameSong(x, s, true));
      if (k) map.set(s.id, k.id);
      else keep.push(s);
    }
    if (!map.size) return;
    const gone = songs.filter((s) => map.has(s.id));
    data.set((d) => {
      const re = (id: string) => map.get(id) ?? id;
      const uniq = (a: string[]) => [...new Set(a.map(re))];
      const plays: Record<string, number> = {};
      for (const [id, n] of Object.entries(d.plays)) plays[re(id)] = (plays[re(id)] || 0) + n;
      const cur = d.cur ? re(d.cur) : null;
      const ctx = uniq(d.ctx);
      return {
        songs: d.songs.filter((s) => !map.has(s.id)),
        lists: d.lists.map((l) => ({ ...l, songs: uniq(l.songs) })),
        queue: uniq(d.queue).filter((id) => id !== cur),
        ctx,
        cur,
        cIndex: cur ? ctx.indexOf(cur) : -1,
        plays,
      };
    });
    for (const s of gone) {
      FS.deleteAsync(songUri(s), { idempotent: true }).catch(() => {});
      // la portada solo se borra si ninguna canción conservada la usa
      if (s.cover && !keep.some((k) => k.cover === s.cover)) FS.deleteAsync(DIRS.covers + s.cover, { idempotent: true }).catch(() => {});
    }
  } finally {
    maintaining = false;
  }
}

/** Elige una imagen y la guarda en /photos. Devuelve el nombre de archivo. */
export async function pickPhoto(): Promise<string | undefined> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
  if (r.canceled) return;
  const name = uid() + '.jpg';
  await FS.copyAsync({ from: r.assets[0].uri, to: DIRS.photos + name });
  return name;
}

export { songUri };
