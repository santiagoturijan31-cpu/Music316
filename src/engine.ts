import { data, player, songUri, coverUri, Song } from './store';
import { mcMetadata, mcState, mcStop, mediaControlOn, startMediaControl, whenMediaControlReady } from './mediacontrol';
import { audioDeck, setEqualizer, startAudioGraph } from './audioRuntime';

/**
 * Motor de audio con DOS reproductores (A/B) para mezcla tipo DJ (crossfade).
 *
 * Modelo de reproducción:
 *  - ctx   = la playlist / artista que se está reproduciendo (contexto)
 *  - queue = "Mi lista": SOLO lo que el usuario agrega deslizando. Suena ANTES de seguir con el contexto.
 */
const deckA = audioDeck('a');
const deckB = audioDeck('b');
let active = deckA;
let idle = deckB;
let initP: Promise<void> | null = null;
let fading = false;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let advancing = false;
let loadedId: string | null = null; // canción cargada en `active`
let loadingUntil = 0; // mientras carga, la UI ya muestra "reproduciendo"
let token = 0; // sube con cada canción nueva: sirve para ignorar reintentos de una canción anterior
let wantPlay = false; // el usuario quiere que suene (se apaga solo con una pausa pedida o al terminar la lista)
const history: string[] = [];

type Next = { id: string; kind: 'queue' | 'ctx' | 'same'; i?: number };

const byId = (id?: string | null) => (id ? data.get().songs.find((s) => s.id === id) : undefined);
const pushHist = (id: string) => { history.push(id); if (history.length > 60) history.shift(); };

export function initEngine() {
  if (!initP) {
    initP = (async () => {
      deckA.setOnEnd(() => { if (active === deckA && !fading) advance(true); });
      deckB.setOnEnd(() => { if (active === deckB && !fading) advance(true); });
      setInterval(tick, 100);
      await startAudioGraph().catch(() => {});
      // Controles de la pantalla de bloqueo / Centro de control / audífonos (siguiente, anterior, pausa, progreso).
      // No se espera: se activa en segundo plano para no retrasar la primera canción.
      startMediaControl({
        play: remotePlay,
        pause: remotePause,
        next: () => { next(); },
        prev: () => { prev(); },
        seek: (sec) => seek(sec),
      });
    })();
  }
  return initP;
}

/** Play pedido desde fuera de la app (pantalla de bloqueo, audífonos). */
async function remotePlay() {
  await initEngine();
  const s = byId(data.get().cur);
  if (!s) return;
  if (loadedId !== s.id) return playNow(s);
  wantPlay = true;
  active.play();
}

function remotePause() {
  wantPlay = false;
  loadingUntil = 0;
  try { active.pause(); } catch {}
  player.set({ playing: false });
}

// Última información enviada al sistema (para mandar solo cuando algo cambia, no 4 veces por segundo)
let mcMetaKey = '';
let mcStateKey = '';

function syncMc(s: Song | undefined, pos: number, dur: number, playing: boolean) {
  if (!mediaControlOn()) return;
  if (!s) {
    if (mcStateKey !== 'none') { mcStateKey = 'none'; mcMetaKey = ''; mcStop(); }
    return;
  }
  const known = dur > 0 && isFinite(dur);
  const mk = s.id + '|' + (known ? 1 : 0); // se reenvían los datos cuando cambia la canción o cuando por fin se conoce la duración
  let force = false;
  if (mk !== mcMetaKey) {
    mcMetaKey = mk;
    mcMetadata({ title: s.title, artist: s.artists.join(', '), album: s.album, artwork: coverUri(s), duration: known ? dur : undefined });
    force = true;
  }
  const sk = s.id + '|' + (playing ? 1 : 0);
  if (force || sk !== mcStateKey) {
    mcStateKey = sk;
    mcState(playing, pos);
  }
}

async function refreshMediaControl() {
  await whenMediaControlReady();
  if (mediaControlOn()) { mcMetaKey = ''; mcStateKey = ''; }
}

function tick() {
  if (!active) return;
  const d = data.get();
  if (!d.cur && active.playing) { wantPlay = false; active.pause(); } // se eliminó la canción que sonaba
  const pos = active.currentTime || 0;
  const dur = active.duration || 0;
  const playingNow = active.playing || fading || Date.now() < loadingUntil;
  player.set({ playing: playingNow, pos, dur, loaded: !!d.cur });
  syncMc(byId(d.cur), pos, dur, playingNow);
  const cf = d.crossfade;
  if (!fading && active.playing && cf > 0 && dur > 0 && dur - pos <= cf + 0.2 && hasNext(true)) {
    startCrossfade(Math.max(1, Math.min(cf, dur - pos)));
  }
}

function hasNext(auto: boolean) {
  const d = data.get();
  if (auto && d.repeat === 'one') return false;
  return d.queue.length > 0 || d.repeat === 'all' || (d.shuffle && d.ctx.length > 1) || d.cIndex < d.ctx.length - 1;
}

function pickNext(auto: boolean): Next | null {
  const d = data.get();
  if (auto && d.repeat === 'one' && d.cur) return { id: d.cur, kind: 'same' };
  if (d.queue.length) return { id: d.queue[0], kind: 'queue' }; // Mi lista primero
  if (!d.ctx.length) return null;
  if (d.shuffle && d.ctx.length > 1) {
    const recent = new Set(history.slice(-Math.min(5, d.ctx.length - 1)));
    let i = -2;
    for (let t = 0; t < 30 && (i === -2 || i === d.cIndex || recent.has(d.ctx[i])); t++) i = Math.floor(Math.random() * d.ctx.length);
    if (i < 0 || i === d.cIndex) i = (d.cIndex + 1) % d.ctx.length;
    return { id: d.ctx[i], kind: 'ctx', i };
  }
  if (d.cIndex + 1 < d.ctx.length) return { id: d.ctx[d.cIndex + 1], kind: 'ctx', i: d.cIndex + 1 };
  return d.repeat === 'all' ? { id: d.ctx[0], kind: 'ctx', i: 0 } : null;
}

/** Aplica al estado la canción elegida (la saca de Mi lista si venía de ahí). */
function commit(n: Next) {
  data.set((d) => {
    if (n.kind === 'queue') {
      const k = d.queue.indexOf(n.id);
      return { cur: n.id, queue: k >= 0 ? d.queue.filter((_, j) => j !== k) : d.queue };
    }
    if (n.kind === 'ctx') return { cur: n.id, cIndex: n.i! };
    return {};
  });
}

function countPlay(id: string) {
  // se cuenta si de verdad sigue siendo la canción actual (evita contar saltos instantáneos)
  setTimeout(() => {
    if (data.get().cur !== id) return;
    data.set((d) => ({ plays: { ...d.plays, [id]: (d.plays[id] || 0) + 1 } }));
  }, 2500);
}

function stopFade() {
  if (fadeTimer) clearInterval(fadeTimer);
  fadeTimer = null;
  fading = false;
  try { idle.pause(); } catch {}
  active.volume = 1;
}

/** Carga y reproduce lo más rápido posible: la UI se actualiza primero y el trabajo pesado va después. */
async function playNow(s: Song) {
  await initEngine();
  if (fading) stopFade();
  const tok = ++token;
  wantPlay = true;
  loadedId = s.id;
  loadingUntil = Date.now() + 3000;
  player.set({ playing: true, pos: 0, dur: 0, loaded: true });
  try { active.pause(); } catch {}
  active.volume = 1;
  await active.replace({ uri: songUri(s) });
  if (tok !== token || !wantPlay) return;
  active.play();
  // Si cambias de canción muchas veces seguidas, a veces el play llega antes de que el archivo cargue y se queda en pausa.
  // Se vuelve a pedir play unas veces, solo si sigue siendo esta canción y el usuario no pausó.
  for (const ms of [350, 900, 1800, 3200]) {
    setTimeout(() => {
      if (tok !== token || !wantPlay || fading) return;
      try { if (!active.playing) active.play(); } catch {}
    }, ms);
  }
  setTimeout(() => { if (tok === token) refreshMediaControl(); }, 250); // pantalla de bloqueo, sin frenar el arranque
  countPlay(s.id);
}

async function go(n: Next) {
  const s = byId(n.id);
  if (!s) return;
  await initEngine();
  if (n.kind === 'same') {
    wantPlay = true;
    active.seekTo(0);
    active.play();
    countPlay(s.id);
    return;
  }
  const cur = data.get().cur;
  if (cur) pushHist(cur);
  commit(n);
  await playNow(s);
}

/** Pone un contexto (playlist, artista, todas) y empieza. Mi lista no se toca. */
export async function playContext(ids: string[], start = 0, shuffle?: boolean) {
  if (!ids.length) return;
  if (shuffle !== undefined) data.set({ shuffle });
  const first = shuffle === true ? Math.floor(Math.random() * ids.length) : Math.min(Math.max(start, 0), ids.length - 1);
  data.set({ ctx: [...ids] });
  await go({ id: ids[first], kind: 'ctx', i: first });
}

/** Reproduce una canción de Mi lista (la saca de la lista). */
export async function playQueueAt(i: number) {
  const id = data.get().queue[i];
  if (id) await go({ id, kind: 'queue' });
}

/** Añade a Mi lista (deslizar a la izquierda). Si no suena nada, arranca esa canción. */
export function enqueue(id: string) {
  const d = data.get();
  if (d.cur === id || d.queue.includes(id)) return;
  if (!d.cur) {
    go({ id, kind: 'ctx', i: Math.max(0, d.ctx.indexOf(id)) });
    return;
  }
  data.set({ queue: [...d.queue, id] });
}

async function advance(auto: boolean) {
  // Solo el avance automático (fin de canción) se protege contra doble disparo.
  // El "siguiente" que pulsas tú nunca se descarta, aunque lo pulses muchas veces seguidas.
  if (auto) {
    if (advancing) return;
    advancing = true;
    setTimeout(() => (advancing = false), 1500);
  }
  await initEngine();
  const n = pickNext(auto);
  if (!n) {
    wantPlay = false;
    active.pause();
    active.seekTo(0);
    loadingUntil = 0;
  } else await go(n);
}

export const next = () => advance(false);

export async function prev() {
  await initEngine();
  if ((active.currentTime || 0) > 3) return active.seekTo(0);
  let id = history.pop();
  while (id && !byId(id)) id = history.pop();
  const s = byId(id);
  if (!s) return active.seekTo(0);
  const i = data.get().ctx.indexOf(s.id);
  data.set(i >= 0 ? { cur: s.id, cIndex: i } : { cur: s.id });
  await playNow(s);
}

export async function toggle() {
  await initEngine();
  const s = byId(data.get().cur);
  if (!s) return;
  if (loadedId !== s.id) return playNow(s); // p. ej. al abrir la app: la canción aún no está cargada
  if (active.playing || Date.now() < loadingUntil) {
    wantPlay = false;
    loadingUntil = 0;
    active.pause();
    player.set({ playing: false });
  } else {
    wantPlay = true;
    active.play();
  }
}

export const seek = (sec: number) => {
  active?.seekTo(sec);
  if (mediaControlOn()) mcState(player.get().playing, sec); // la pantalla de bloqueo salta al mismo punto
};

/** Crossfade con curva de potencia constante (coseno/seno). */
async function startCrossfade(secs: number) {
  if (fading) return;
  const n = pickNext(false);
  const s = n && n.kind !== 'same' ? byId(n.id) : undefined;
  if (!n || !s) return;
  fading = true;
  const cur = data.get().cur;
  if (cur) pushHist(cur);
  await initEngine();
  idle.volume = 0;
  await idle.replace({ uri: songUri(s) });
  if (!fading) return;
  idle.play();
  const t0 = Date.now();
  const outgoing = active;
  const incoming = idle;
  fadeTimer = setInterval(() => {
    const t = Math.min(1, (Date.now() - t0) / (secs * 1000));
    outgoing.volume = Math.max(0, Math.cos((t * Math.PI) / 2));
    incoming.volume = Math.min(1, Math.sin((t * Math.PI) / 2));
    if (t >= 1) {
      if (fadeTimer) clearInterval(fadeTimer);
      fadeTimer = null;
      outgoing.pause();
      active = incoming;
      idle = outgoing;
      fading = false;
      loadedId = s.id;
      commit(n);
      refreshMediaControl();
      countPlay(s.id);
    }
  }, 60);
}

/** Botón "mezclar ahora": entra la siguiente canción de inmediato con una mezcla corta. */
export async function mixNow() {
  await initEngine();
  if (fading || !active.playing || !hasNext(false)) return;
  startCrossfade(Math.max(3, data.get().crossfade || 5));
}

export function setCrossfade(sec: number) {
  data.set({ crossfade: sec });
}

export function setShuffle(v: boolean) { data.set({ shuffle: v }); }
export function setEq(eq: number[], eqPreset: string) { data.set({ eq, eqPreset }); setEqualizer(eq); }
export function nudgeLyrics(id: string, delta: number) {
  data.set((d) => {
    const v = Math.round(Math.max(-5, Math.min(5, (d.lyricOffset[id] || 0) + delta)) * 100) / 100;
    const o = { ...d.lyricOffset };
    if (v === 0) delete o[id]; else o[id] = v;
    return { lyricOffset: o };
  });
}
/** Ecualizador visual: apagado → olas → líneas → apagado. */
export function cycleViz() {
  data.set((d) => ({ viz: d.viz === 'off' ? 'waves' : d.viz === 'waves' ? 'bars' : 'off' }));
}
export function cycleRepeat() {
  data.set((d) => ({ repeat: d.repeat === 'off' ? 'all' : d.repeat === 'all' ? 'one' : 'off' }));
}

export function moveInQueue(from: number, to: number) {
  data.set((d) => {
    if (to < 0 || to >= d.queue.length || from === to) return {};
    const q = [...d.queue];
    const [x] = q.splice(from, 1);
    q.splice(to, 0, x);
    return { queue: q };
  });
}

export function removeFromQueue(i: number) {
  data.set((d) => ({ queue: d.queue.filter((_, k) => k !== i) }));
}
