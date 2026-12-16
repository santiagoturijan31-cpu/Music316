import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Audio, AudioContext, AudioManager, AudioTagHandle, BiquadFilterNode, useAudioTagContext } from 'react-native-audio-api';
import { data, player } from './store';

type DeckId = 'a' | 'b';
type Deck = { source: string; handle: AudioTagHandle | null; pos: number; dur: number; playing: boolean; volume: number; ready: boolean; resolveLoad?: () => void; onEnd?: () => void };
const decks: Record<DeckId, Deck> = {
  a: { source: '', handle: null, pos: 0, dur: 0, playing: false, volume: 1, ready: false },
  b: { source: '', handle: null, pos: 0, dur: 0, playing: false, volume: 0, ready: false },
};
AudioManager.setSystemOptions({ ios: { category: 'playback' } });
const context = new AudioContext({ latencyHint: 'playback' });
const filters: Partial<Record<DeckId, BiquadFilterNode[]>> = {};

export function audioDeck(id: DeckId) {
  return {
    get currentTime() { return decks[id].pos; },
    get duration() { return decks[id].dur; },
    get playing() { return decks[id].playing; },
    get volume() { return decks[id].volume; },
    set volume(v: number) { decks[id].volume = Math.max(0, Math.min(1, v)); if (decks[id].ready) decks[id].handle?.setVolume(decks[id].volume); },
    replace(source: { uri: string }) { const d = decks[id]; d.resolveLoad?.(); d.source = source.uri; d.pos = 0; d.dur = 0; d.playing = false; d.ready = false; publish(); return new Promise<void>((resolve) => { d.resolveLoad = resolve; }); },
    play() { decks[id].playing = true; if (decks[id].ready) decks[id].handle?.play(); publish(); },
    pause() { decks[id].handle?.pause(); decks[id].playing = false; publish(); },
    seekTo(sec: number) { decks[id].pos = Math.max(0, sec); decks[id].handle?.seekToTime(decks[id].pos); publish(); },
    seekToTime(sec: number) { decks[id].pos = Math.max(0, sec); decks[id].handle?.seekToTime(decks[id].pos); publish(); },
    setOnEnd(cb?: () => void) { decks[id].onEnd = cb; },
  };
}

let publish = () => {};
export function setEqualizer(gains: number[]) {
  Object.values(filters).forEach((chain) => chain?.forEach((f, i) => { f.gain.setTargetAtTime(gains[i] || 0, context.currentTime, 0.025); }));
}

export async function startAudioGraph() {
  await context.resume();
}

export function AudioRuntime() {
  const [, setVersion] = useState(0);
  const refs = { a: useRef<AudioTagHandle>(null), b: useRef<AudioTagHandle>(null) };
  publish = () => setVersion((n) => n + 1);
  useEffect(() => { void startAudioGraph().catch(() => {}); }, []);

  const route = (id: DeckId) => {
    const handle = refs[id].current;
    if (!handle) return;
    decks[id].handle = handle;
    try {
      const source = context.createMediaElementSource(handle);
      const freqs = [60, 230, 910, 3600, 14000];
      const chain = freqs.map((frequency, i) => {
        const filter = context.createBiquadFilter();
        filter.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking';
        filter.frequency.value = frequency;
        filter.Q.value = i === 1 || i === 3 ? 0.85 : 0.75;
        filter.gain.value = data.get().eq[i] || 0;
        return filter;
      });
      source.connect(chain[0]);
      chain.forEach((f, i) => f.connect(chain[i + 1] || context.destination));
      filters[id] = chain;
    } catch (e) { console.warn('No se pudo conectar el ecualizador', e); }
  };

  const audio = (id: DeckId) => (
    <DeckAudio
      key={id}
      id={id}
      handleRef={refs[id]}
      onLoad={() => route(id)}
    />
  );
  return <>{audio('a')}{audio('b')}</>;
}

function DeckAudio({ id, handleRef, onLoad }: { id: DeckId; handleRef: React.RefObject<AudioTagHandle | null>; onLoad: () => void }) {
  const sourceUri = decks[id].source;
  const source = useMemo(() => ({ uri: sourceUri }), [sourceUri]);
  const loaded = () => {
    if (decks[id].source !== sourceUri) return;
    const d = decks[id];
    d.handle = handleRef.current;
    d.ready = true;
    d.handle?.setVolume(d.volume);
    onLoad();
    d.resolveLoad?.();
    d.resolveLoad = undefined;
    if (d.playing) d.handle?.play();
    publish();
  };
  return <Audio ref={handleRef} context={context} source={source} volume={decks[id].volume} preload="auto"
    onLoad={loaded}
    onPositionChange={(time) => { decks[id].pos = time; publish(); }}
    onEnded={() => { decks[id].playing = false; publish(); decks[id].onEnd?.(); }}
    onPlay={() => { decks[id].playing = true; publish(); }}
    onPause={() => { decks[id].playing = false; publish(); }}
    onError={(e) => { const d = decks[id]; d.playing = false; d.resolveLoad?.(); d.resolveLoad = undefined; publish(); console.warn('Error de reproducción', e.message); }}
  ><DeckObserver id={id} /></Audio>;
}

function DeckObserver({ id }: { id: DeckId }) {
  const audio = useAudioTagContext();
  useEffect(() => { decks[id].dur = audio.duration; publish(); }, [audio.duration, id]);
  return null;
}
