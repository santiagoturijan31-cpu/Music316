import React, { useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, PanResponder, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C, Cover, Glass, IconBtn, Sheet, T } from './ui';
import { Song, songsOf, useData, usePlayer } from './store';
import * as E from './engine';

export const H = Dimensions.get('window').height;
const W = Dimensions.get('window').width;
export const MINI_H = 64;
export const TAB_H = 62;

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

  const go = (to: number, v = 0) => {
    open.current = to === 0;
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
      {/* mini barra */}
      <Animated.View
        {...miniPan.panHandlers}
        style={{ position: 'absolute', left: 10, right: 10, bottom: miniBottom, opacity: miniOpacity }}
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
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <IconBtn name="chevron-down" onPress={() => go(H)} />
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' }} />
            <IconBtn name="options" onPress={() => setMx(true)} />
          </View>
          <View style={{ alignItems: 'center', marginTop: 24 }}>
            <Cover song={song} size={cs} radius={36} />
          </View>
          <View style={{ marginTop: 28 }}>
            <T n={1} style={{ fontSize: 24, fontWeight: '800' }}>{song.title}</T>
            <T n={1} style={{ color: C.dim, fontSize: 17, marginTop: 2 }}>{song.artists.join(', ')}</T>
          </View>
          <View style={{ marginTop: 14 }}>
            <Slider pos={p.pos} dur={p.dur} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
            <IconBtn name="shuffle" active={d.shuffle} onPress={() => E.setShuffle(!d.shuffle)} />
            <IconBtn name="play-skip-back" size={28} box={56} onPress={() => E.prev()} bg="transparent" />
            <IconBtn name={play ? 'pause' : 'play'} size={34} box={74} bg={C.text} color="#000" onPress={() => E.toggle()} />
            <IconBtn name="play-skip-forward" size={28} box={56} onPress={() => E.next()} bg="transparent" />
            <IconBtn name={d.repeat === 'one' ? 'repeat' : 'repeat'} active={d.repeat !== 'off'} onPress={E.cycleRepeat} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 }}>
            <IconBtn name="swap-horizontal" onPress={() => E.mixNow()} active={d.crossfade > 0} />
            <IconBtn name="add" onPress={() => onAdd(song)} />
            <IconBtn name="list" onPress={() => setQ(true)} />
          </View>
        </View>
      </Animated.View>

      <QueueSheet visible={q} onClose={() => setQ(false)} />
      <MixerSheet visible={mx} onClose={() => setMx(false)} />
    </>
  );
}
