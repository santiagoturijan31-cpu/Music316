import * as FS from 'expo-file-system/legacy';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOK: Record<string, number> = {};
for (let i = 0; i < 64; i++) LOOK[B64[i]] = i;

export function b64ToBytes(b64: string): Uint8Array {
  const s = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const a = LOOK[s[i]], b = LOOK[s[i + 1]], c = LOOK[s[i + 2]], d = LOOK[s[i + 3]];
    out[o++] = (a << 2) | (b >> 4);
    if (c !== undefined) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (d !== undefined) out[o++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, o);
}

export function bytesToB64(u: Uint8Array): string {
  let r = '';
  for (let i = 0; i < u.length; i += 3) {
    const a = u[i], b = u[i + 1], c = u[i + 2];
    r += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    r += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    r += c === undefined ? '=' : B64[c & 63];
  }
  return r;
}

function decodeText(bytes: Uint8Array, enc: number): string {
  let s = '';
  if (enc === 0) { for (const b of bytes) s += String.fromCharCode(b); return s; }
  if (enc === 3) {
    try { return decodeURIComponent(escape(String.fromCharCode(...bytes))); } catch { return String.fromCharCode(...bytes); }
  }
  let le = true, i = 0;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) { le = false; i = 2; }
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) { i = 2; }
  for (; i + 1 < bytes.length; i += 2) s += String.fromCharCode(le ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
  return s;
}

const clean = (s: string) => s.replace(/\0/g, '').trim();

export type Tags = { title?: string; artist?: string; album?: string; picture?: Uint8Array };

/** Lee ID3v2 (mp3). Para otros formatos devuelve vacío y se usa el nombre del archivo. */
export async function readTags(uri: string): Promise<Tags> {
  try {
    const head = b64ToBytes(await FS.readAsStringAsync(uri, { encoding: 'base64', position: 0, length: 10 }));
    if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return {};
    const ver = head[3];
    const size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9];
    const len = Math.min(size, 3_000_000);
    const buf = b64ToBytes(await FS.readAsStringAsync(uri, { encoding: 'base64', position: 10, length: len }));
    const tags: Tags = {};
    let p = 0;
    const idLen = ver === 2 ? 3 : 4;
    while (p + idLen + 6 < buf.length) {
      const id = String.fromCharCode(...buf.subarray(p, p + idLen));
      if (!/^[A-Z0-9]+$/.test(id)) break;
      let fsz: number;
      let hdr: number;
      if (ver === 2) { fsz = (buf[p + 3] << 16) | (buf[p + 4] << 8) | buf[p + 5]; hdr = 6; }
      else if (ver === 4) { fsz = (buf[p + 4] << 21) | (buf[p + 5] << 14) | (buf[p + 6] << 7) | buf[p + 7]; hdr = 10; }
      else { fsz = ((buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7]) >>> 0; hdr = 10; }
      if (fsz <= 0 || p + hdr + fsz > buf.length) break;
      const body = buf.subarray(p + hdr, p + hdr + fsz);
      if (id === 'TIT2' || id === 'TT2') tags.title = clean(decodeText(body.subarray(1), body[0]));
      else if (id === 'TPE1' || id === 'TP1') tags.artist = clean(decodeText(body.subarray(1), body[0]));
      else if (id === 'TALB' || id === 'TAL') tags.album = clean(decodeText(body.subarray(1), body[0]));
      else if ((id === 'APIC' || id === 'PIC') && !tags.picture) {
        const enc = body[0];
        let q = 1;
        if (id === 'APIC') { while (q < body.length && body[q] !== 0) q++; q++; } else q += 3;
        q++; // tipo de imagen
        if (enc === 1 || enc === 2) { while (q + 1 < body.length && !(body[q] === 0 && body[q + 1] === 0)) q += 2; q += 2; }
        else { while (q < body.length && body[q] !== 0) q++; q++; }
        if (q < body.length) tags.picture = body.subarray(q);
      }
      p += hdr + fsz;
    }
    return tags;
  } catch {
    return {};
  }
}

export function splitArtists(a: string): string[] {
  const parts = a.split(/\s*(?:,|;|&|\/|\sfeat\.?\s|\sft\.?\s|\sx\s|\scon\s)\s*/i).map((x) => x.trim()).filter(Boolean);
  return parts.length ? [...new Set(parts)] : ['Desconocido'];
}

export function fromFilename(name: string): { title: string; artist?: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base };
}
