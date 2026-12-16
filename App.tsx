import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Dimensions, FlatList, Keyboard, LayoutAnimation, PanResponder, Pressable, ScrollView, StatusBar, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C, Cover, Glass, IconBtn, Sheet, T } from './src/ui';
import { Song, albumIndex, artistIndex, bumpArtistHit, data, loadData, removeSong, searchAlbums, searchArtists, songsOf, topArtists, uid, useData, useUI } from './src/store';
import { importFiles, maintainLibrary, pickPhoto } from './src/library';
import { ensureArtistPhoto } from './src/artists';
import * as E from './src/engine';
import { H, PlayerLayer, TAB_H } from './src/Player';
import { AudioRuntime } from './src/audioRuntime';

type View_ = { t: 'list'; id: string } | { t: 'artist'; name: string } | { t: 'album'; key: string } | { t: 'all' } | null;

/* ---------- fila de canción con gestos ---------- */
/** Deslizador propio (sin librerías): derecha = onRight, izquierda = onLeft. */
function SwipeRow({ children, onRight, onLeft }: { children: React.ReactNode; onRight: () => void; onLeft: () => void }) {
  const x = useRef(new Animated.Value(0)).current;
  const cb = useRef({ onRight, onLeft });
  cb.current = { onRight, onLeft };
  const LIM = 110;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(-LIM, Math.min(LIM, g.dx * 0.7))),
      onPanResponderRelease: (_, g) => {
        if (g.dx > 80) cb.current.onRight();
        else if (g.dx < -80) cb.current.onLeft();
        Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
    }),
  ).current;
  const leftOp = x.interpolate({ inputRange: [0, 60], outputRange: [0, 1], extrapolate: 'clamp' });
  const rightOp = x.interpolate({ inputRange: [-60, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <View style={{ backgroundColor: C.bg }}>
      <Animated.View style={{ position: 'absolute', left: 24, top: 0, bottom: 0, justifyContent: 'center', opacity: leftOp }}>
        <Ionicons name="albums" size={24} color="#fff" />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', right: 24, top: 0, bottom: 0, justifyContent: 'center', opacity: rightOp }}>
        <Ionicons name="list" size={24} color={C.red} />
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: C.bg }}>
        {children}
      </Animated.View>
    </View>
  );
}

function SongRow({ song, onPress, onAddToList, extra }: { song: Song; onPress: () => void; onAddToList: (s: Song) => void; extra?: React.ReactNode }) {
  const d = useData();
  const cur = d.cur === song.id;
  return (
    <SwipeRow
      onRight={() => onAddToList(song)} // deslizar a la DERECHA = añadir a playlist (solo Biblioteca)
      onLeft={() => E.enqueue(song.id)} // deslizar a la IZQUIERDA = Mi lista
    >
      <Pressable
        onPress={onPress}
        onLongPress={() =>
          Alert.alert('Eliminar canción', `¿Eliminar "${song.title}" de la biblioteca?`, [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Eliminar', style: 'destructive', onPress: () => removeSong(song.id) },
          ])
        }
        delayLongPress={450}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: pressed ? '#1b1b20' : C.bg })}
      >
        <Cover song={song} size={50} />
        <View style={{ flex: 1 }}>
          <T n={1} style={{ fontWeight: '600', color: cur ? C.red : C.text }}>{song.title}</T>
          <T n={1} style={{ color: C.dim, fontSize: 13 }}>{song.artists.join(', ')}</T>
        </View>
        {extra}
      </Pressable>
    </SwipeRow>
  );
}

/* ---------- hojas: elegir playlist, crear/editar playlist, añadir canciones ---------- */
function PickList({ song, onClose }: { song: Song | null; onClose: () => void }) {
  const d = useData();
  const libLists = d.lists.filter((l) => !l.main); // solo las de Biblioteca, nunca las de géneros
  return (
    <Sheet visible={!!song} onClose={onClose}>
      <T style={{ fontSize: 20, fontWeight: '700', marginBottom: 10 }}>Añadir a playlist</T>
      <ScrollView style={{ maxHeight: 380 }}>
        {libLists.map((l) => (
          <Pressable
            key={l.id}
            onPress={() => {
              if (song && !l.songs.includes(song.id)) data.set((s) => ({ lists: s.lists.map((x) => (x.id === l.id ? { ...x, songs: [...x.songs, song.id] } : x)) }));
              onClose();
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}
          >
            <Cover photo={l.photo} size={44} icon="albums" />
            <T style={{ fontWeight: '600' }}>{l.name}</T>
          </Pressable>
        ))}
        {!libLists.length && <T style={{ color: C.dim, padding: 20, textAlign: 'center' }}>Aún no tienes playlists en Biblioteca. Crea una con el botón + de Biblioteca</T>}
      </ScrollView>
    </Sheet>
  );
}

function ListEditor({ id, creating, onClose }: { id?: string; creating?: 'main' | 'sec'; onClose: () => void }) {
  const d = useData();
  const l = d.lists.find((x) => x.id === id);
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | undefined>();
  useEffect(() => {
    setName(l?.name ?? '');
    setPhoto(l?.photo);
  }, [id, creating]);
  const visible = !!creating || !!l;
  const isMain = l ? l.main : creating === 'main';
  const save = () => {
    const n = name.trim();
    if (!n) return;
    if (creating) data.set((s) => ({ lists: [...s.lists, { id: uid(), name: n, photo, main: creating === 'main', songs: [], created: Date.now() }] }));
    else data.set((s) => ({ lists: s.lists.map((x) => (x.id === id ? { ...x, name: n, photo } : x)) }));
    onClose();
  };
  const move = (dir: -1 | 1) =>
    data.set((s) => {
      const peers = s.lists.filter((x) => x.main === l!.main);
      const i = peers.findIndex((x) => x.id === id);
      const j = i + dir;
      if (j < 0 || j >= peers.length) return {};
      const a = peers[i], b = peers[j];
      return { lists: s.lists.map((x) => (x.id === a.id ? b : x.id === b.id ? a : x)) };
    });
  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 }}>
        <Pressable onPress={async () => { const p = await pickPhoto(); if (p) setPhoto(p); }}>
          <Cover photo={photo} size={84} radius={22} icon="image" />
        </Pressable>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Nombre de la playlist"
          placeholderTextColor={C.dim}
          style={{ flex: 1, color: '#fff', fontSize: 18, borderBottomWidth: 1, borderColor: C.line, paddingVertical: 8 }}
        />
      </View>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Ionicons name={isMain ? 'star' : 'library-outline'} size={20} color={C.dim} />
          <T style={{ color: C.dim }}>{isMain ? 'Género (Inicio)' : 'Playlist (Biblioteca)'}</T>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {!creating && <IconBtn name="arrow-back" onPress={() => move(-1)} />}
          {!creating && <IconBtn name="arrow-forward" onPress={() => move(1)} />}
          {!creating && (
            <IconBtn
              name="trash"
              color={C.red}
              onPress={() =>
                Alert.alert('Eliminar playlist', `¿Eliminar "${l?.name}"? Las canciones se conservan.`, [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Eliminar', style: 'destructive', onPress: () => { data.set((s) => ({ lists: s.lists.filter((x) => x.id !== id) })); onClose(); } },
                ])
              }
            />
          )}
          <IconBtn name="checkmark" bg={C.red} onPress={save} />
        </View>
      </View>
    </Sheet>
  );
}

function AddSongs({ listId, onClose }: { listId: string | null; onClose: () => void }) {
  const d = useData();
  const [sel, setSel] = useState<string[]>([]);
  const [fq, setFq] = useState('');
  const isMain = !!d.lists.find((x) => x.id === listId)?.main;
  const [mode, setMode] = useState<'choose' | 'lib'>('choose');
  useEffect(() => { setSel([]); setFq(''); setMode(isMain ? 'choose' : 'lib'); }, [listId, isMain]);
  const addIds = (ids: string[]) => {
    data.set((s) => ({ lists: s.lists.map((x) => (x.id === listId ? { ...x, songs: [...new Set([...x.songs, ...ids])] } : x)) }));
    onClose();
  };
  return (
    <Sheet visible={!!listId} onClose={onClose}>
      {mode === 'choose' ? (
        <View style={{ flexDirection: 'row', gap: 16, justifyContent: 'center', paddingVertical: 10 }}>
          <IconBtn name="library" size={30} box={78} onPress={() => setMode('lib')} />
          <IconBtn name="folder-open" size={30} box={78} onPress={async () => { const ids = await importFiles(); if (ids.length) addIds(ids); }} />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, paddingHorizontal: 12, marginBottom: 8 }}>
            <Ionicons name="search" size={18} color={C.dim} />
            <TextInput value={fq} onChangeText={setFq} placeholder="Buscar" placeholderTextColor={C.dim} autoCorrect={false} style={{ flex: 1, color: '#fff', paddingVertical: 10, paddingHorizontal: 8 }} />
            {!!fq && <Ionicons name="close-circle" size={18} color={C.dim} onPress={() => setFq('')} />}
          </View>
          <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
            {d.songs.filter((s) => !fq.trim() || (s.title + ' ' + s.artists.join(' ')).toLowerCase().includes(fq.trim().toLowerCase())).map((s) => {
              const on = sel.includes(s.id);
              return (
                <Pressable key={s.id} onPress={() => setSel(on ? sel.filter((x) => x !== s.id) : [...sel, s.id])} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
                  <Cover song={s} size={42} />
                  <View style={{ flex: 1 }}>
                    <T n={1}>{s.title}</T>
                    <T n={1} style={{ color: C.dim, fontSize: 12 }}>{s.artists.join(', ')}</T>
                  </View>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? C.red : C.dim} />
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={{ alignItems: 'flex-end', marginTop: 10 }}>
            <IconBtn name="checkmark" bg={C.red} onPress={() => addIds(sel)} />
          </View>
        </>
      )}
    </Sheet>
  );
}

/* ---------- detalle (playlist / artista / todas) ---------- */
function Detail({ view, back, open, openAdd, pickSong, editList }: { view: NonNullable<View_>; back: () => void; open: (v: View_) => void; openAdd: (id: string) => void; pickSong: (s: Song) => void; editList: (id: string) => void }) {
  const d = useData();
  const ins = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [bar, setBar] = useState(false); // buscador flotante
  const [focus, setFocus] = useState(false);
  const lastY = useRef(0);
  const barA = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(barA, { toValue: bar ? 1 : 0, duration: 180, useNativeDriver: true }).start(); }, [bar]);
  const onScroll = (e: any) => {
    const yy = e.nativeEvent.contentOffset.y;
    const dy = yy - lastY.current;
    lastY.current = yy;
    if (yy < 220) setBar(false); // arriba del todo ya se ve el buscador normal
    else if (dy < -6) setBar(true); // deslizar un poco hacia arriba = aparece
    else if (dy > 6 && !focus && !q) setBar(false);
  };
  const { playerOpen } = useUI();
  // al entrar al reproductor se quita la búsqueda (texto, barra flotante y teclado)
  useEffect(() => {
    if (!playerOpen) return;
    setQ('');
    setBar(false);
    Keyboard.dismiss();
  }, [playerOpen]);
  useEffect(() => { if (view.t === 'artist') ensureArtistPhoto(view.name); }, [view.t === 'artist' ? view.name : '']);

  const list = view.t === 'list' ? d.lists.find((l) => l.id === view.id) : undefined;
  const album = view.t === 'album' ? albumIndex(d).get(view.key) : undefined;
  const title = view.t === 'list' ? list?.name ?? '' : view.t === 'artist' ? view.name : view.t === 'album' ? album?.name ?? '' : 'Todas las canciones';
  // `all` = lista completa (sin buscar). `songs` = lo que se ve (con la búsqueda aplicada).
  const all = useMemo<Song[]>(
    () =>
      view.t === 'list'
        ? songsOf(d, list?.songs ?? [])
        : view.t === 'artist'
          ? artistIndex(d).get(view.name) ?? artistIndex(d, true).get(view.name) ?? [] // si lo encontraste buscando y solo sale como invitado, igual se ve
          : view.t === 'album'
            ? album?.songs ?? []
            : [...d.songs].sort((a, b) => a.title.localeCompare(b.title)),
    [d, view],
  );
  const songs = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? all.filter((x) => (x.title + ' ' + x.artists.join(' ')).toLowerCase().includes(n)) : all;
  }, [all, q]);
  // álbumes del artista (aparecen debajo de su perfil)
  const artistAlbums = useMemo(
    () => view.t === 'artist'
      ? [...albumIndex(d).values()].filter((a) => a.songs.some((s) => s.artists.includes(view.name))).sort((a, b) => b.songs.length - a.songs.length || a.name.localeCompare(b.name))
      : [],
    [d, view],
  );
  const ids = songs.map((s) => s.id);
  const allIds = all.map((s) => s.id);
  const photo = view.t === 'list' ? list?.photo : view.t === 'artist' ? d.artistPhotos[view.name] : undefined;
  const bottom = ins.bottom + TAB_H + 100;

  /** Tocar una canción: la cola es la lista COMPLETA (no solo los resultados de la búsqueda) y la búsqueda se limpia sola. */
  const playFrom = (id: string) => {
    E.playContext(allIds, Math.max(0, allIds.indexOf(id)));
    setQ('');
    setBar(false);
    Keyboard.dismiss();
  };

  const header = (
    <View style={{ alignItems: 'center', paddingBottom: 12 }}>
      <Cover photo={photo} song={!photo && view.t !== 'all' ? all.find((s) => s.cover) ?? all[0] : undefined} size={170} radius={view.t === 'artist' ? 85 : 30} icon={view.t === 'artist' ? 'person' : 'albums'} />
      <T style={{ fontSize: 26, fontWeight: '800', marginTop: 12, textAlign: 'center', paddingHorizontal: 16 }}>{title}</T>
      {view.t === 'album' && !!album && <T style={{ color: C.dim, marginTop: 2 }}>{album.artist}</T>}
      <T style={{ color: C.dim, marginTop: 2 }}>{songs.length} canciones</T>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
        <IconBtn name="play" bg={C.red} onPress={() => E.playContext(ids, 0, false)} />
        <IconBtn name="shuffle" onPress={() => E.playContext(ids, 0, true)} />
        {view.t === 'list' && <IconBtn name="add" onPress={() => openAdd(view.id)} />}
        {view.t === 'list' && <IconBtn name="create-outline" onPress={() => editList(view.id)} />}
        {view.t === 'artist' && (
          <IconBtn name="camera-outline" onPress={async () => { const p = await pickPhoto(); if (p) data.set((s) => ({ artistPhotos: { ...s.artistPhotos, [view.name]: p } })); }} />
        )}
      </View>
      {view.t === 'artist' && !!artistAlbums.length && (
        <View style={{ width: '100%', marginTop: 22 }}>
          <T style={{ fontSize: 20, fontWeight: '700', paddingHorizontal: 20, marginBottom: 8 }}>Álbumes</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14 }}>
            {artistAlbums.map((a) => (
              <Pressable key={a.key} onPress={() => open({ t: 'album', key: a.key })} style={{ width: 120 }}>
                <Cover song={a.songs.find((s) => s.cover) ?? a.songs[0]} size={120} radius={16} icon="disc" />
                <T n={1} style={{ marginTop: 6, fontWeight: '600', fontSize: 13 }}>{a.name}</T>
                <T style={{ color: C.dim, fontSize: 12 }}>{a.songs.length} {a.songs.length === 1 ? 'canción' : 'canciones'}</T>
              </Pressable>
            ))}
          </ScrollView>
          <T style={{ fontSize: 20, fontWeight: '700', paddingHorizontal: 20, marginTop: 22 }}>Canciones</T>
        </View>
      )}
      <View style={{ width: '100%', paddingHorizontal: 16, marginTop: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#16161a', borderRadius: 14, paddingHorizontal: 12 }}>
          <Ionicons name="search" size={18} color={C.dim} />
          <TextInput value={q} onChangeText={setQ} placeholder="Buscar" placeholderTextColor={C.dim} style={{ flex: 1, color: '#fff', paddingVertical: 10, paddingHorizontal: 8 }} />
        </View>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: ins.top + 4, paddingHorizontal: 12, flexDirection: 'row' }}>
        <IconBtn name="chevron-back" onPress={back} />
      </View>
      <Animated.View
        pointerEvents={bar ? 'auto' : 'none'}
        style={{ position: 'absolute', top: ins.top + 4, left: 64, right: 12, zIndex: 20, opacity: barA, transform: [{ translateY: barA.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }] }}
      >
        <Glass radius={22} style={{ height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
          <Ionicons name="search" size={18} color={C.dim} />
          <TextInput
            value={q}
            onChangeText={setQ}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            placeholder="Buscar"
            placeholderTextColor={C.dim}
            autoCorrect={false}
            style={{ flex: 1, color: '#fff', paddingVertical: 10, paddingHorizontal: 8 }}
          />
          {!!q && <Ionicons name="close-circle" size={18} color={C.dim} onPress={() => setQ('')} />}
        </Glass>
      </Animated.View>
      <FlatList
        data={songs}
        keyExtractor={(s) => s.id}
        onScroll={onScroll}
        scrollEventThrottle={16}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: bottom }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item, index }) => (
          <SongRow
            song={item}
            onAddToList={pickSong}
            onPress={() => playFrom(item.id)}
            extra={
              view.t === 'list' ? (
                <IconBtn name="remove-circle-outline" size={20} box={36} bg="transparent" onPress={() => data.set((s) => ({ lists: s.lists.map((x) => (x.id === view.id ? { ...x, songs: x.songs.filter((i) => i !== item.id) } : x)) }))} />
              ) : undefined
            }
          />
        )}
        ListEmptyComponent={<T style={{ color: C.dim, textAlign: 'center', padding: 30 }}>Sin canciones</T>}
      />
    </View>
  );
}

/* ---------- Inicio ---------- */
const PADH = 16;
const GAPH = 14;
const TW = (Dimensions.get('window').width - PADH * 2 - GAPH) / 2; // ancho de cada playlist (2 por fila)
const TH = TW + 48; // + nombre y número de canciones
const slot = (i: number) => ({ x: (i % 2) * (TW + GAPH), y: Math.floor(i / 2) * (TH + GAPH) });

/** Playlist principal. Tocar = abrir. Mantener presionada = agarrarla y arrastrarla a otro lugar. */
function MainTile({ l, d, x, y, dragging, dx, dy, onOpen, onStart, onMove, onEnd }: {
  l: { id: string; name: string; photo?: string; songs: string[] }; d: any; x: number; y: number; dragging: boolean; dx: number; dy: number;
  onOpen: () => void; onStart: () => void; onMove: (dx: number, dy: number, moveY: number) => void; onEnd: (dx: number, dy: number) => void;
}) {
  const cb = useRef({ onOpen, onStart, onMove, onEnd });
  cb.current = { onOpen, onStart, onMove, onEnd };
  const st = useRef<{ timer: any; active: boolean; moved: boolean }>({ timer: null, active: false, moved: false });
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        // antes de agarrarla se puede deslizar la pantalla normal; ya agarrada, nadie se la quita
        onPanResponderTerminationRequest: () => !st.current.active,
        onPanResponderGrant: () => {
          st.current.moved = false;
          st.current.active = false;
          st.current.timer = setTimeout(() => { st.current.active = true; cb.current.onStart(); }, 380);
        },
        onPanResponderMove: (_, g) => {
          if (st.current.active) cb.current.onMove(g.dx, g.dy, g.moveY);
          else if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) { st.current.moved = true; clearTimeout(st.current.timer); }
        },
        onPanResponderRelease: (_, g) => {
          clearTimeout(st.current.timer);
          if (st.current.active) { st.current.active = false; cb.current.onEnd(g.dx, g.dy); }
          else if (!st.current.moved) cb.current.onOpen();
        },
        onPanResponderTerminate: (_, g) => {
          clearTimeout(st.current.timer);
          if (st.current.active) { st.current.active = false; cb.current.onEnd(g.dx, g.dy); }
        },
      }),
    [],
  );
  const first = songsOf(d, l.songs);
  return (
    <View
      {...pan.panHandlers}
      style={{
        position: 'absolute', left: x, top: y, width: TW, height: TH,
        zIndex: dragging ? 10 : 0,
        opacity: dragging ? 0.92 : 1,
        transform: [{ translateX: dragging ? dx : 0 }, { translateY: dragging ? dy : 0 }, { scale: dragging ? 1.05 : 1 }],
      }}
    >
      <View style={{ width: TW, height: TW, borderRadius: 28, overflow: 'hidden' }}>
        {/* fill: la imagen se ajusta al cuadro (centrada y recortada) */}
        <Cover fill photo={l.photo} song={!l.photo ? first.find((s) => s.cover) ?? first[0] : undefined} size={TW * 0.6} radius={28} icon="albums" />
      </View>
      <T n={1} style={{ fontWeight: '700', marginTop: 8, fontSize: 16 }}>{l.name}</T>
      <T style={{ color: C.dim, fontSize: 12 }}>{l.songs.length} canciones</T>
    </View>
  );
}

function reorderMains(from: number, to: number) {
  data.set((s) => {
    const m = s.lists.filter((l) => l.main);
    const [it] = m.splice(from, 1);
    m.splice(to, 0, it);
    let k = 0;
    return { lists: s.lists.map((l) => (l.main ? m[k++] : l)) };
  });
}

function Home({ open, onNew }: { open: (v: View_) => void; onNew: () => void }) {
  const d = useData();
  const ins = useSafeAreaInsets();
  const mains = d.lists.filter((l) => l.main);
  const rows = Math.ceil(mains.length / 2);

  const [drag, setDragState] = useState<{ from: number; dx: number; dy: number } | null>(null);
  const dragRef = useRef<typeof drag>(null);
  const setDrag = (v: typeof drag) => { dragRef.current = v; setDragState(v); };
  const raw = useRef({ dx: 0, dy: 0, moveY: 0 });
  const prevT = useRef(-1);
  const scroll = useRef<any>(null);
  const sY = useRef(0); // scroll actual
  const sY0 = useRef(0); // scroll al agarrar
  const viewH = useRef(0);
  const contH = useRef(0);

  const target = (from: number, dx: number, dy: number) => {
    const p = slot(from);
    const cx = p.x + TW / 2 + dx;
    const cy = p.y + TH / 2 + dy;
    const col = cx < TW + GAPH / 2 ? 0 : 1;
    const row = Math.max(0, Math.min(rows - 1, Math.floor(cy / (TH + GAPH))));
    return Math.max(0, Math.min(mains.length - 1, row * 2 + col));
  };
  // el dedo + lo que se ha desplazado la pantalla desde que la agarraste
  const refresh = () => {
    const x = dragRef.current;
    if (!x) return;
    const dy = raw.current.dy + (sY.current - sY0.current);
    const t = target(x.from, raw.current.dx, dy);
    if (t !== prevT.current) { prevT.current = t; LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); }
    setDrag({ from: x.from, dx: raw.current.dx, dy });
  };
  const dragging = !!drag;
  // al arrastrar cerca del borde de arriba o de abajo, la pantalla se desplaza sola
  useEffect(() => {
    if (!dragging) return;
    const top = ins.top + 110;
    const bottom = H - ins.bottom - TAB_H - 70;
    const id = setInterval(() => {
      const my = raw.current.moveY;
      let v = 0;
      if (my > 0 && my < top) v = -Math.min(14, (top - my) / 6 + 3);
      else if (my > bottom) v = Math.min(14, (my - bottom) / 6 + 3);
      if (!v) return;
      const max = Math.max(0, contH.current - viewH.current);
      const ny = Math.max(0, Math.min(max, sY.current + v));
      if (ny === sY.current) return;
      scroll.current?.scrollTo({ y: ny, animated: false });
      sY.current = ny;
      refresh();
    }, 16);
    return () => clearInterval(id);
  }, [dragging]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingTop: ins.top + 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T style={{ fontSize: 32, fontWeight: '800' }}>Inicio</T>
        <IconBtn name="add" size={26} bg={C.red} onPress={onNew} />
      </View>
      <ScrollView
        ref={scroll}
        scrollEnabled={!drag}
        scrollEventThrottle={16}
        onScroll={(e) => { sY.current = e.nativeEvent.contentOffset.y; }}
        onLayout={(e) => { viewH.current = e.nativeEvent.layout.height; }}
        onContentSizeChange={(_, h) => { contH.current = h; }}
        contentContainerStyle={{ padding: PADH, paddingBottom: ins.bottom + TAB_H + 120 }}
      >
        <View style={{ height: rows ? rows * (TH + GAPH) - GAPH : 0 }}>
          {mains.map((l, i) => {
            let ni = i;
            if (drag && i !== drag.from) {
              const t = target(drag.from, drag.dx, drag.dy);
              if (drag.from < i && i <= t) ni = i - 1;
              else if (t <= i && i < drag.from) ni = i + 1;
            }
            const p = slot(drag && i === drag.from ? i : ni);
            return (
              <MainTile
                key={l.id}
                l={l}
                d={d}
                x={p.x}
                y={p.y}
                dragging={drag?.from === i}
                dx={drag?.dx ?? 0}
                dy={drag?.dy ?? 0}
                onOpen={() => open({ t: 'list', id: l.id })}
                onStart={() => { raw.current = { dx: 0, dy: 0, moveY: 0 }; sY0.current = sY.current; prevT.current = i; setDrag({ from: i, dx: 0, dy: 0 }); }}
                onMove={(dx, dy, moveY) => { raw.current = { dx, dy, moveY }; refresh(); }}
                onEnd={(dx, dy) => {
                  const x = dragRef.current;
                  setDrag(null);
                  if (!x) return;
                  const t = target(x.from, dx, dy + (sY.current - sY0.current));
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  if (t !== x.from) reorderMains(x.from, t);
                }}
              />
            );
          })}
        </View>
        {!mains.length && <T style={{ color: C.dim, textAlign: 'center', marginTop: 60 }}>Toca + para crear tu primera playlist</T>}
      </ScrollView>
    </View>
  );
}

/* ---------- Biblioteca ---------- */
function Library({ open, onNew }: { open: (v: View_) => void; onNew: () => void }) {
  const d = useData();
  const ins = useSafeAreaInsets();
  const { playerOpen } = useUI();
  const [aq, setAq] = useState(''); // buscador de artistas
  useEffect(() => {
    if (!playerOpen) return;
    setAq('');
    Keyboard.dismiss();
  }, [playerOpen]);
  const seconds = d.lists.filter((l) => !l.main);
  const artists = topArtists(d, 12); // solo por lo que escuchas, pones en playlists o buscas (nada aleatorio)
  const albums = [...albumIndex(d).values()]
    .sort((a, b) => b.songs.length - a.songs.length || a.name.localeCompare(b.name))
    .slice(0, 30);
  const found = aq.trim() ? searchArtists(d, aq) : [];
  const foundAlbums = aq.trim() ? searchAlbums(d, aq) : [];
  const searching = !!aq.trim();
  // fotos de artista automáticas (solo las que se ven en pantalla)
  const photoKey = (searching ? found.slice(0, 12) : artists).map((a) => a.name).join('|');
  useEffect(() => {
    (searching ? found.slice(0, 12) : artists).forEach((a) => ensureArtistPhoto(a.name));
  }, [photoKey]);
  const openArtist = (name: string, fromSearch: boolean) => {
    if (fromSearch) bumpArtistHit(name); // buscarlo y abrirlo lo sube en "más escuchados"
    setAq('');
    Keyboard.dismiss();
    open({ t: 'artist', name });
  };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingTop: ins.top + 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T style={{ fontSize: 32, fontWeight: '800' }}>Biblioteca</T>
        <IconBtn name="add" size={26} bg={C.red} onPress={onNew} />
      </View>
      <View style={{ paddingHorizontal: 16, marginTop: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#16161a', borderRadius: 16, paddingHorizontal: 12 }}>
          <Ionicons name="search" size={18} color={C.dim} />
          <TextInput value={aq} onChangeText={setAq} placeholder="Buscar artistas o álbumes" placeholderTextColor={C.dim} autoCorrect={false} autoCapitalize="none" style={{ flex: 1, color: '#fff', paddingVertical: 11, paddingHorizontal: 8 }} />
          {!!aq && <Ionicons name="close-circle" size={18} color={C.dim} onPress={() => setAq('')} />}
        </View>
      </View>
      {searching ? (
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingVertical: 12, paddingBottom: ins.bottom + TAB_H + 120 }}>
          {!!found.length && <T style={{ fontSize: 18, fontWeight: '700', paddingHorizontal: 20, marginBottom: 4 }}>Artistas</T>}
          {found.map((a) => (
            <Pressable key={a.name} onPress={() => openArtist(a.name, true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 8 }}>
              <Cover photo={d.artistPhotos[a.name]} song={!d.artistPhotos[a.name] ? a.songs.find((s) => s.cover) ?? a.songs[0] : undefined} size={54} icon="person" />
              <View style={{ flex: 1 }}>
                <T n={1} style={{ fontWeight: '700', fontSize: 16 }}>{a.name}</T>
                <T style={{ color: C.dim, fontSize: 12 }}>{a.songs.length} {a.songs.length === 1 ? 'canción' : 'canciones'}</T>
              </View>
              <Ionicons name="chevron-forward" size={20} color={C.dim} />
            </Pressable>
          ))}
          {!!foundAlbums.length && <T style={{ fontSize: 18, fontWeight: '700', paddingHorizontal: 20, marginTop: found.length ? 16 : 0, marginBottom: 4 }}>Álbumes</T>}
          {foundAlbums.map((a) => (
            <Pressable key={a.key} onPress={() => { setAq(''); Keyboard.dismiss(); open({ t: 'album', key: a.key }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 8 }}>
              <Cover song={a.songs.find((s) => s.cover) ?? a.songs[0]} size={54} radius={12} icon="disc" />
              <View style={{ flex: 1 }}>
                <T n={1} style={{ fontWeight: '700', fontSize: 16 }}>{a.name}</T>
                <T n={1} style={{ color: C.dim, fontSize: 12 }}>{a.artist} · {a.songs.length} {a.songs.length === 1 ? 'canción' : 'canciones'}</T>
              </View>
              <Ionicons name="chevron-forward" size={20} color={C.dim} />
            </Pressable>
          ))}
          {!found.length && !foundAlbums.length && <T style={{ color: C.dim, textAlign: 'center', padding: 30 }}>No hay artistas ni álbumes con ese nombre en tu música</T>}
        </ScrollView>
      ) : (
      <ScrollView contentContainerStyle={{ paddingVertical: 16, paddingBottom: ins.bottom + TAB_H + 120 }}>
        <Pressable onPress={() => open({ t: 'all' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 8 }}>
          <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="musical-notes" size={24} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '700', fontSize: 16 }}>Todas las canciones</T>
            <T style={{ color: C.dim, fontSize: 12 }}>{d.songs.length} canciones</T>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </Pressable>

        <T style={{ fontSize: 20, fontWeight: '700', paddingHorizontal: 20, marginTop: 20, marginBottom: 8 }}>Playlists</T>
        {!seconds.length && <T style={{ color: C.dim, paddingHorizontal: 20, fontSize: 13 }}>Toca + para crear una playlist con canciones de tus géneros</T>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14 }}>
          {seconds.map((l) => (
            <Pressable key={l.id} onPress={() => open({ t: 'list', id: l.id })} style={{ width: 110, alignItems: 'center' }}>
              <Cover photo={l.photo} song={!l.photo ? songsOf(d, l.songs)[0] : undefined} size={110} icon="albums" />
              <T n={1} style={{ marginTop: 6, fontWeight: '600', fontSize: 13 }}>{l.name}</T>
            </Pressable>
          ))}
        </ScrollView>

        <T style={{ fontSize: 20, fontWeight: '700', paddingHorizontal: 20, marginTop: 24, marginBottom: 8 }}>Artistas más escuchados</T>
        {!artists.length && (
          <T style={{ color: C.dim, paddingHorizontal: 20, fontSize: 13 }}>Aquí aparecen los artistas que escuchas, que agregas a tus playlists o que buscas arriba</T>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, rowGap: 16 }}>
          {artists.map((a) => (
            <Pressable key={a.name} onPress={() => openArtist(a.name, false)} style={{ width: '33.33%', alignItems: 'center' }}>
              <Cover photo={d.artistPhotos[a.name]} song={!d.artistPhotos[a.name] ? a.songs.find((s) => s.cover) ?? a.songs[0] : undefined} size={92} icon="person" />
              <T n={1} style={{ marginTop: 6, fontSize: 13, fontWeight: '600', maxWidth: 100 }}>{a.name}</T>
            </Pressable>
          ))}
        </View>

        {!!albums.length && <T style={{ fontSize: 20, fontWeight: '700', paddingHorizontal: 20, marginTop: 26, marginBottom: 8 }}>Álbumes</T>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14 }}>
          {albums.map((a) => (
            <Pressable key={a.key} onPress={() => open({ t: 'album', key: a.key })} style={{ width: 120 }}>
              <Cover song={a.songs.find((s) => s.cover) ?? a.songs[0]} size={120} radius={16} icon="disc" />
              <T n={1} style={{ marginTop: 6, fontWeight: '600', fontSize: 13 }}>{a.name}</T>
              <T n={1} style={{ color: C.dim, fontSize: 12 }}>{a.artist}</T>
            </Pressable>
          ))}
        </ScrollView>
      </ScrollView>
      )}
    </View>
  );
}

/* ---------- raíz ---------- */
function Root() {
  const ins = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<'home' | 'lib'>('home');
  // cada pestaña recuerda en qué pantalla estabas (playlist, artista, álbum…) aunque cambies de pestaña
  const [stacks, setStacks] = useState<Record<'home' | 'lib', NonNullable<View_>[]>>({ home: [], lib: [] });
  const push = (k: 'home' | 'lib') => (v: View_) => setStacks((s) => (v ? { ...s, [k]: [...s[k], v] } : { ...s, [k]: [] }));
  const pop = (k: 'home' | 'lib') => () => setStacks((s) => ({ ...s, [k]: s[k].slice(0, -1) }));
  const [pick, setPick] = useState<Song | null>(null);
  const [edit, setEdit] = useState<string | undefined>();
  const [creating, setCreating] = useState<'main' | 'sec' | undefined>();
  const [addTo, setAddTo] = useState<string | null>(null);
  const y = useRef(new Animated.Value(H)).current;

  useEffect(() => {
    loadData().then(() => {
      setReady(true);
      E.initEngine();
      maintainLibrary().catch(() => {}); // completa álbumes y junta duplicados ya guardados
    });
  }, []);
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const tabY = y.interpolate({ inputRange: [H - 200, H], outputRange: [TAB_H + ins.bottom + 40, 0], extrapolate: 'clamp' });
  const icons: [typeof tab, keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap][] = [['home', 'home', 'home-outline'], ['lib', 'library', 'library-outline']];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="light-content" />
      <AudioRuntime />
      <View style={{ flex: 1 }}>
        {(['home', 'lib'] as const).map((k) => {
          const stack = stacks[k];
          const top = stack[stack.length - 1];
          return (
            <View key={k} style={{ flex: 1, display: tab === k ? 'flex' : 'none' }}>
              {top ? (
                <Detail key={stack.length} view={top} back={pop(k)} open={push(k)} openAdd={setAddTo} pickSong={setPick} editList={setEdit} />
              ) : k === 'home' ? (
                <Home open={push(k)} onNew={() => setCreating('main')} />
              ) : (
                <Library open={push(k)} onNew={() => setCreating('sec')} />
              )}
            </View>
          );
        })}
      </View>

      <PlayerLayer y={y} onAdd={setPick} />

      <Animated.View style={{ position: 'absolute', left: 40, right: 40, bottom: ins.bottom + 6, transform: [{ translateY: tabY }] }}>
        <Glass radius={34} style={{ height: TAB_H - 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
          {icons.map(([k, on, off]) => (
            <Pressable key={k} onPress={() => { if (k === tab) setStacks((s) => ({ ...s, [k]: [] })); else setTab(k); }} hitSlop={10} style={{ width: 80, alignItems: 'center' }}>
              <Ionicons name={tab === k ? on : off} size={27} color={tab === k ? C.red : '#fff'} />
            </Pressable>
          ))}
        </Glass>
      </Animated.View>

      <PickList song={pick} onClose={() => setPick(null)} />
      <ListEditor id={edit} creating={creating} onClose={() => { setEdit(undefined); setCreating(undefined); }} />
      <AddSongs listId={addTo} onClose={() => setAddTo(null)} />
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <SafeAreaProvider>
        <Root />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
