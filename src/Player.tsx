import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Image, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C, Cover, Glass, IconBtn, Sheet, T } from './ui';
import { Song, coverUri, songsOf, ui, useData, usePlayer, useUI } from './store';
import { useLyrics } from './lyrics';
import * as E from './engine';

export const H = Dimensions.get('window').height;
const W = Dimensions.get('window').width;
export const MINI_H = 64;
export const TAB_H = 62;
/** Si la música lleva este tiempo en pausa y el reproductor está cerrado, la barra mini desaparece. */
const MINI_HIDE_MS = 2 * 60 * 1000;
const NB = 'transparent'; // botones sin círculo de fondo

/** Fondo del reproductor: la portada muy desenfocada, así el color del álbum se vuelve el fondo (con transición al cambiar de canción). */
const SHADE_STEPS = 28;
function AmbientBG({ uri }: { uri?: string }) {
  const [layers, setLayers] = useState<{ prev?: string; cur?: string }>({ cur: uri });
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    setLayers((l) => (l.cur === uri ? l : { prev: l.cur, cur: uri }));
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 650, useNativeDriver: true }).start();
  }, [uri]);
  const img = { position: 'absolute' as const, left: -W * 0.5, top: -H * 0.15, width: W * 2, height: H * 1.3 };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {!!layers.prev && <Image source={{ uri: layers.prev }} blurRadius={60} resizeMode="cover" style={img} />}
      {!!layers.cur && (
        <Animated.Image source={{ uri: layers.cur }} blurRadius={60} resizeMode="cover" style={[img, { opacity: a }]} />
      )}
      {/* Oscurecido en degradado continuo (de 0.18 arriba a 0.52 abajo): ya no hay un corte entre la parte de arriba y la de los controles */}
      <View style={StyleSheet.absoluteFill}>
        {Array.from({ length: SHADE_STEPS }, (_, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: `rgba(0,0,0,${(0.18 + 0.34 * (i / (SHADE_STEPS - 1))).toFixed(3)})` }} />
        ))}
      </View>
    </View>
  );
}

type Box = { y: number; h: number };
const AnimatedScroll = Animated.createAnimatedComponent(ScrollView);

/** Una línea de la letra. Se aclara al llegar su turno, se va apagando al pasar, y se desvanece al acercarse a los bordes del área. */
const LyricLine = React.memo(function LyricLine({ text, t, dist, scrollY, box, vh, onLayout }: {
  text: string; t: number; dist: number; scrollY: Animated.Value; box?: Box; vh: number; onLayout: (b: Box) => void;
}) {
  const far = Math.abs(dist);
  const target = dist === 0 ? 1 : far === 1 ? 0.5 : far === 2 ? 0.34 : 0.2;
  const o = useRef(new Animated.Value(target)).current;
  useEffect(() => {
    Animated.timing(o, { toValue: target, duration: 450, useNativeDriver: true }).start();
  }, [target]);
  const scale = o.interpolate({ inputRange: [0.2, 1], outputRange: [0.9, 1] });
  let opacity: any = o;
  const F = Math.min(vh * 0.24, vh / 2 - 2);
  if (box && F > 8) {
    const c = box.y + box.h / 2; // centro de la línea; el desvanecido depende de dónde está respecto al área visible
    opacity = Animated.multiply(o, scrollY.interpolate({ inputRange: [c - vh, c - vh + F, c - F, c], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }));
  }
  const gap = text === '♪';
  return (
    <Pressable onPress={() => E.seek(t)} onLayout={(e) => onLayout({ y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height })}>
      <Animated.View style={{ opacity, transform: [{ scale }], transformOrigin: 'left center', paddingVertical: gap ? 10 : 11 }}>
        <T style={{ fontSize: gap ? 22 : 30, fontWeight: '800', lineHeight: gap ? 26 : 38, letterSpacing: -0.4, color: '#fff' }}>{text}</T>
      </Animated.View>
    </Pressable>
  );
});

/** Letras sincronizadas: la línea que suena se centra y se resalta; las demás se apagan y se desvanecen en los bordes. Tocar una línea salta a ese momento. */
function Synced({ lines, pos, height }: { lines: { t: number; text: string }[]; pos: number; height: number }) {
  const ref = useRef<any>(null);
  const lay = useRef<Box[]>([]);
  const measured = useRef(0);
  const [laid, setLaid] = useState(false);
  const scrollY = useRef(new Animated.Value(0)).current;
  const touched = useRef(0); // última vez que el usuario movió la lista a mano

  let idx = -1;
  const t = pos + 0.3;
  let lo = 0, hi = lines.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (lines[m].t <= t) { idx = m; lo = m + 1; } else hi = m - 1;
  }
  useEffect(() => {
    if (idx < 0 || !laid || Date.now() - touched.current < 3500) return;
    const b = lay.current[idx];
    if (!b) return;
    // una línea muy larga se alinea arriba para que se lea completa; las normales quedan un poco por encima del centro
    const y = b.h > height * 0.6 ? b.y - 16 : b.y + b.h / 2 - height * 0.4;
    ref.current?.scrollTo({ y: Math.max(0, y), animated: true });
  }, [idx, laid, height]);
  return (
    <AnimatedScroll
      ref={ref}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      onScrollBeginDrag={() => { touched.current = Date.now(); }}
      onMomentumScrollEnd={() => { touched.current = Date.now(); }}
      contentContainerStyle={{ paddingHorizontal: 28, paddingTop: height * 0.3, paddingBottom: height * 0.7 }}
    >
      {lines.map((l, i) => (
        <LyricLine
          key={i}
          text={l.text}
          t={l.t}
          dist={idx < 0 ? i + 1 : i - idx}
          scrollY={scrollY}
          box={laid ? lay.current[i] : undefined}
          vh={height}
          onLayout={(b) => {
            if (!lay.current[i]) measured.current += 1;
            lay.current[i] = b;
            if (measured.current >= lines.length) setLaid(true);
          }}
        />
      ))}
    </AnimatedScroll>
  );
}

function LyricsView({ song, pos, dur, height }: { song: Song; pos: number; dur: number; height: number }) {
  const L = useLyrics(song, dur);
  const lines = L.id === song.id ? L.lyrics?.synced ?? null : null;
  const msg = (t: string) => (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 }}>
      <T style={{ color: 'rgba(255,255,255,0.7)', textAlign: 'center', fontSize: 16 }}>{t}</T>
    </View>
  );
  if (L.id !== song.id || L.status === 'loading') return msg('Buscando letra…');
  if (L.status === 'none' || !L.lyrics) return msg('No encontré letra para esta canción (la primera vez necesita internet)');
  if (!lines) {
    return (
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 28, paddingVertical: 16, paddingBottom: 60 }}>
        <T style={{ fontSize: 22, fontWeight: '700', lineHeight: 32, color: 'rgba(255,255,255,0.9)' }}>{L.lyrics.plain}</T>
      </ScrollView>
    );
  }
  return <Synced key={song.id} lines={lines} pos={pos} height={height} />;
}

const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
};

function Slider({ pos, dur }: { pos: number; dur: number }) {
  const [w, setW] = useState(1);
  const [drag, setDrag] = useState<number | null>(null);
  const wRef = useRef(1);
  wRef.current = w;
  const durRef = useRef(dur);
  durRef.current = dur;
  const pan = useMemo(() => {
    const at = (x: number) => Math.max(0, Math.min(1, x / wRef.current));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => setDrag(at(e.nativeEvent.locationX)),
      onPanResponderMove: (e) => setDrag(at(e.nativeEvent.locationX)),
      onPanResponderRelease: (e) => {
        const f = at(e.nativeEvent.locationX);
        E.seek(f * durRef.current);
        setDrag(null);
      },
    });
  }, []);
  const f = drag ?? (dur > 0 ? Math.min(1, pos / dur) : 0);
  return (
    <View>
      <View {...pan.panHandlers} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: 30, justifyContent: 'center' }}>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)' }}>
          <View style={{ width: `${f * 100}%`, height: 5, borderRadius: 3, backgroundColor: C.text }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: f * w - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: C.text }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T style={{ color: C.dim, fontSize: 12 }}>{fmt(drag != null ? drag * dur : pos)}</T>
        <T style={{ color: C.dim, fontSize: 12 }}>-{fmt(dur - (drag != null ? drag * dur : pos))}</T>
      </View>
    </View>
  );
}

const ROW = 58;

function QRow({ song, index, shift, dragging, dy, onStart, onMove, onEnd, onPlay, onRemove }: {
  song: any; index: number; shift: number; dragging: boolean; dy: number;
  onStart: (i: number) => void; onMove: (dy: number) => void; onEnd: (dy: number) => void; onPlay: () => void; onRemove: () => void;
}) {
  const idx = useRef(index);
  idx.current = index;
  const cb = useRef({ onStart, onMove, onEnd });
  cb.current = { onStart, onMove, onEnd };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => cb.current.onStart(idx.current),
        onPanResponderMove: (_, g) => cb.current.onMove(g.dy),
        onPanResponderRelease: (_, g) => cb.current.onEnd(g.dy),
        onPanResponderTerminate: (_, g) => cb.current.onEnd(g.dy),
      }),
    [],
  );
  return (
    <View
      style={{
        height: ROW, flexDirection: 'row', alignItems: 'center', gap: 10,
        transform: [{ translateY: dragging ? dy : shift * ROW }],
        zIndex: dragging ? 10 : 0,
        backgroundColor: dragging ? 'rgba(60,60,70,0.95)' : 'transparent',
        borderRadius: 14, paddingHorizontal: 4,
      }}
    >
      <Pressable onPress={onPlay} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Cover song={song} size={44} />
        <View style={{ flex: 1 }}>
          <T n={1} style={{ fontWeight: '600' }}>{song.title}</T>
          <T n={1} style={{ color: C.dim, fontSize: 12 }}>{song.artists.join(', ')}</T>
        </View>
      </Pressable>
      <IconBtn name="close" size={16} box={34} onPress={onRemove} />
      <View {...pan.panHandlers} hitSlop={8} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="reorder-three" size={26} color={C.dim} />
      </View>
    </View>
  );
}

function QueueSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const d = useData();
  const songs = songsOf(d, d.queue);
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const dragRef = useRef<{ from: number; dy: number } | null>(null);
  const setD = (v: { from: number; dy: number } | null) => { dragRef.current = v; setDrag(v); };
  const target = (from: number, dy: number) => Math.max(0, Math.min(songs.length - 1, Math.round(from + dy / ROW)));
  return (
    <Sheet visible={visible} onClose={onClose}>
      <T style={{ fontSize: 20, fontWeight: '700', marginBottom: 8 }}>Mi lista</T>
      <ScrollView style={{ maxHeight: 460 }} scrollEnabled={!drag}>
        {songs.map((s, i) => {
          let shift = 0;
          if (drag && i !== drag.from) {
            const t = target(drag.from, drag.dy);
            if (drag.from < i && i <= t) shift = -1;
            else if (t <= i && i < drag.from) shift = 1;
          }
          return (
            <QRow
              key={s.id}
              song={s}
              index={i}
              shift={shift}
              dragging={drag?.from === i}
              dy={drag?.dy ?? 0}
              onStart={(from) => setD({ from, dy: 0 })}
              onMove={(dy) => dragRef.current && setD({ from: dragRef.current.from, dy })}
              onEnd={(dy) => {
                const x = dragRef.current;
                setD(null);
                if (x) E.moveInQueue(x.from, target(x.from, dy));
              }}
              onPlay={() => { E.playQueueAt(i); onClose(); }}
              onRemove={() => E.removeFromQueue(i)}
            />
          );
        })}
        {!songs.length && <T style={{ color: C.dim, textAlign: 'center', padding: 24 }}>Desliza una canción a la izquierda para agregarla aquí</T>}
      </ScrollView>
    </Sheet>
  );
}

function MixerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const d = useData();
  const chip = (label: string, on: boolean, f: () => void) => (
    <Pressable key={label} onPress={f} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: on ? C.red : 'rgba(255,255,255,0.1)' }}>
      <T style={{ fontWeight: '600', fontSize: 14 }}>{label}</T>
    </Pressable>
  );
  return (
    <Sheet visible={visible} onClose={onClose}>
      <T style={{ fontSize: 20, fontWeight: '700', marginBottom: 14 }}>Mixer</T>
      <T style={{ color: C.dim, marginBottom: 8 }}>Mezcla entre canciones (crossfade)</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
        {[0, 3, 5, 8, 12].map((s) => chip(s === 0 ? 'No' : s + ' s', d.crossfade === s, () => E.setCrossfade(s)))}
      </View>
      <View style={{ alignItems: 'center' }}>
        <IconBtn name="swap-horizontal" size={28} box={64} bg={C.red} onPress={() => { E.mixNow(); onClose(); }} />
      </View>
    </Sheet>
  );
}

export function PlayerLayer({ y, onAdd }: { y: Animated.Value; onAdd: (s: Song) => void }) {
  const ins = useSafeAreaInsets();
  const d = useData();
  const p = usePlayer();
  const song = songsOf(d, d.cur ? [d.cur] : [])[0];
  const open = useRef(false);
  const [q, setQ] = useState(false);
  const [mx, setMx] = useState(false);
  const [lyr, setLyr] = useState(false);
  const [lh, setLh] = useState(0); // alto del área de letras (se mide solo)
  const [away, setAway] = useState(false); // pausa larga con el reproductor cerrado: se oculta la barra mini
  const { playerOpen } = useUI();

  useEffect(() => {
    if (p.playing || playerOpen) { setAway(false); return; }
    const t = setTimeout(() => setAway(true), MINI_HIDE_MS);
    return () => clearTimeout(t);
  }, [p.playing, playerOpen]);

  const go = (to: number, v = 0) => {
    open.current = to === 0;
    ui.set({ playerOpen: to === 0 }); // la pantalla de abajo (buscadores, etc.) se entera de que el reproductor se abrió
    Animated.spring(y, { toValue: to, velocity: v, stiffness: 320, damping: 30, mass: 1, useNativeDriver: true }).start();
  };

  const makePan = (capture: boolean) => {
    const should = (_: any, g: any) => Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx) * 0.8;
    return PanResponder.create({
      [capture ? 'onMoveShouldSetPanResponderCapture' : 'onMoveShouldSetPanResponder']: should,
      onPanResponderGrant: () => { y.stopAnimation(); },
      onPanResponderMove: (_, g) => {
        const base = open.current ? 0 : H;
        y.setValue(Math.max(0, Math.min(H, base + g.dy)));
      },
      onPanResponderRelease: (_, g) => {
        const wasOpen = open.current;
        const toOpen = wasOpen ? !(g.dy > H * 0.15 || g.vy > 0.45) : g.dy < -30 || g.vy < -0.4;
        go(toOpen ? 0 : H, g.vy / 1);
      },
      onPanResponderTerminate: () => go(open.current ? 0 : H),
    });
  };
  const miniPan = useRef(makePan(true)).current;
  const panelPan = useRef(makePan(false)).current;

  const miniOpacity = y.interpolate({ inputRange: [H - 140, H], outputRange: [0, 1], extrapolate: 'clamp' });
  const miniBottom = ins.bottom + TAB_H + 8;

  if (!song) return null;
  const play = p.playing;
  const cs = Math.min(W - 64, 360);

  return (
    <>
      {/* mini barra (desaparece tras una pausa larga con el reproductor cerrado) */}
      <Animated.View
        {...miniPan.panHandlers}
        style={{ position: 'absolute', left: 10, right: 10, bottom: miniBottom, opacity: miniOpacity, display: away && !play ? 'none' : 'flex' }}
        pointerEvents="box-none"
      >
        <Pressable onPress={() => go(0)}>
          <Glass radius={32} style={{ height: MINI_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 10 }}>
            <Cover song={song} size={48} />
            <View style={{ flex: 1 }}>
              <T n={1} style={{ fontWeight: '700' }}>{song.title}</T>
              <T n={1} style={{ color: C.dim, fontSize: 12 }}>{song.artists.join(', ')}</T>
            </View>
            <IconBtn name={play ? 'pause' : 'play'} onPress={() => E.toggle()} box={44} bg="transparent" />
            <IconBtn name="play-forward" onPress={() => E.next()} box={44} bg="transparent" />
          </Glass>
        </Pressable>
      </Animated.View>

      {/* panel completo */}
      <Animated.View
        {...panelPan.panHandlers}
        pointerEvents="box-none"
        style={{ position: 'absolute', left: 0, right: 0, top: 0, height: H, transform: [{ translateY: y }] }}
      >
        <View style={{ flex: 1, backgroundColor: '#0a0a0d', paddingTop: ins.top + 6, paddingHorizontal: 28, paddingBottom: ins.bottom + 16 }}>
          <AmbientBG uri={coverUri(song)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <IconBtn name="chevron-down" bg={NB} size={28} onPress={() => go(H)} />
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' }} />
            <IconBtn name="options" bg={NB} size={26} onPress={() => setMx(true)} />
          </View>

          {lyr ? (
            <>
              {/* con letras: portada pequeña arriba y toda la pantalla para la letra */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
                <Cover song={song} size={52} radius={12} />
                <View style={{ flex: 1 }}>
                  <T n={1} style={{ fontSize: 18, fontWeight: '800' }}>{song.title}</T>
                  <T n={1} style={{ color: 'rgba(255,255,255,0.65)', fontSize: 15 }}>{song.artists.join(', ')}</T>
                </View>
              </View>
              <View style={{ flex: 1, marginTop: 6, marginHorizontal: -28 }} onLayout={(e) => setLh(e.nativeEvent.layout.height)}>
                {lh > 0 && <LyricsView song={song} pos={p.pos} dur={p.dur} height={lh} />}
              </View>
            </>
          ) : (
            <>
              <View style={{ alignItems: 'center', marginTop: 24, height: cs }}>
                <Cover song={song} size={cs} radius={36} />
              </View>
              <View style={{ marginTop: 28 }}>
                <T n={1} style={{ fontSize: 24, fontWeight: '800' }}>{song.title}</T>
                <T n={1} style={{ color: 'rgba(255,255,255,0.65)', fontSize: 17, marginTop: 2 }}>{song.artists.join(', ')}</T>
              </View>
            </>
          )}

          <View style={{ marginTop: 14 }}>
            <Slider pos={p.pos} dur={p.dur} />
          </View>
          {/* controles sin círculos: solo el icono (lo activo se pinta de rojo) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
            <IconBtn name="shuffle" bg={NB} size={26} active={d.shuffle} onPress={() => E.setShuffle(!d.shuffle)} />
            <IconBtn name="play-skip-back" bg={NB} size={36} box={56} onPress={() => E.prev()} />
            <IconBtn name={play ? 'pause' : 'play'} bg={NB} size={58} box={78} onPress={() => E.toggle()} />
            <IconBtn name="play-skip-forward" bg={NB} size={36} box={56} onPress={() => E.next()} />
            <IconBtn name="repeat" bg={NB} size={26} active={d.repeat !== 'off'} onPress={E.cycleRepeat} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 }}>
            <IconBtn name="swap-horizontal" bg={NB} size={26} onPress={() => E.mixNow()} active={d.crossfade > 0} />
            <IconBtn name="chatbubble-ellipses" bg={NB} size={26} active={lyr} onPress={() => setLyr(!lyr)} />
            <IconBtn name="add" bg={NB} size={28} onPress={() => onAdd(song)} />
            <IconBtn name="list" bg={NB} size={26} onPress={() => setQ(true)} />
          </View>
        </View>
      </Animated.View>

      <QueueSheet visible={q} onClose={() => setQ(false)} />
      <MixerSheet visible={mx} onClose={() => setMx(false)} />
    </>
  );
}
