/**
 * Controles del sistema (pantalla de bloqueo, Centro de control, audífonos) con `expo-media-control`.
 *
 * Es lo que permite que los botones siguiente / anterior / pausa / barra de progreso de la pantalla de bloqueo
 * le hablen a la app (expo-audio dibuja los botones pero no avisa cuando los tocas).
 *
 * - Necesita el build nativo (tu workflow de GitHub). En Expo Go el módulo no existe: se detecta solo y la app
 *   sigue con el método anterior (`setActiveForLockScreen` de expo-audio).
 * - IMPORTANTE: nunca usar los dos a la vez (lo pide el autor del módulo). `mediaControlOn()` decide cuál.
 */
let MC: any = null;
let CMD: any = null;
let PS: any = null;
try {
  // require dentro de try: si el módulo nativo no está, la app NO se cae.
  // @ts-ignore
  const m = require('expo-media-control');
  MC = m.MediaControl;
  CMD = m.Command;
  PS = m.PlaybackState;
} catch {}

let on = false;
let readyP: Promise<void> = Promise.resolve();

export const mediaControlOn = () => on;
export const whenMediaControlReady = () => readyP;

export type RemoteHandlers = {
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
};

export function startMediaControl(h: RemoteHandlers) {
  if (!MC || !CMD || !PS) return readyP;
  readyP = (async () => {
    try {
      await MC.enableMediaControls({
        capabilities: [CMD.PLAY, CMD.PAUSE, CMD.NEXT_TRACK, CMD.PREVIOUS_TRACK, CMD.SEEK],
      });
      MC.addListener((e: any) => {
        switch (e?.command) {
          case CMD.PLAY: return h.play();
          case CMD.PAUSE: return h.pause();
          case CMD.NEXT_TRACK: return h.next();
          case CMD.PREVIOUS_TRACK: return h.prev();
          case CMD.SEEK: {
            const p = Number(e?.data?.position);
            if (isFinite(p)) h.seek(p);
            return;
          }
        }
      });
      on = true;
    } catch {
      on = false; // algo falló al activarlo: se usa el método anterior
    }
  })();
  return readyP;
}

export function mcMetadata(m: { title: string; artist: string; album?: string; artwork?: string; duration?: number }) {
  if (!on) return;
  try {
    const p: any = MC.updateMetadata({
      title: m.title,
      artist: m.artist,
      album: m.album || undefined,
      artwork: m.artwork ? { uri: m.artwork } : undefined,
      duration: m.duration,
    });
    p?.catch?.(() => {});
  } catch {}
}

export function mcState(playing: boolean, pos: number) {
  if (!on) return;
  try {
    const p: any = MC.updatePlaybackState(playing ? PS.PLAYING : PS.PAUSED, Math.max(0, pos || 0), playing ? 1 : 0);
    p?.catch?.(() => {});
  } catch {}
}

export function mcStop() {
  if (!on) return;
  try {
    const p: any = MC.updatePlaybackState(PS.STOPPED);
    p?.catch?.(() => {});
  } catch {}
}
