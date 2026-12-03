import * as FS from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { data, DIRS, Song, uid, songUri } from './store';
import { bytesToB64, fromFilename, readTags, splitArtists } from './tags';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/g, ' ').trim();
const keyOf = (title: string, artists: string[]) => norm(title) + '|' + artists.map(norm).sort().join(',');

/** Abre el selector de archivos, copia al almacenamiento de la app y quita duplicados. Devuelve los ids nuevos. */
export async function importFiles(): Promise<string[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return [];
  const existing = new Map(data.get().songs.map((s) => [keyOf(s.title, s.artists), s.id]));
  const ids: string[] = [];
  const added: Song[] = [];
  for (const a of res.assets) {
    try {
      const tags = await readTags(a.uri);
      const fb = fromFilename(a.name);
      const title = tags.title || fb.title;
      const artists = splitArtists(tags.artist || fb.artist || 'Desconocido');
      const k = keyOf(title, artists);
      const dup = existing.get(k);
      if (dup) { ids.push(dup); continue; } // duplicada: no se agrega, pero se puede usar para la playlist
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
      added.push({ id, title, artists, file, cover, added: Date.now() });
      existing.set(k, id);
      ids.push(id);
    } catch {}
  }
  if (added.length) data.set((d) => ({ songs: [...d.songs, ...added] }));
  return ids;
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
