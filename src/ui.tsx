import React, { ReactNode, useEffect, useState } from 'react';
import { Image, Keyboard, Modal, Platform, Pressable, StyleProp, Text, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Ionicons } from '@expo/vector-icons';
import { coverUri, photoUri, Song } from './store';

export const C = { bg: '#050507', card: '#16161a', text: '#fff', dim: '#9a9aa3', red: '#ff2d3f', line: 'rgba(255,255,255,0.08)' };

let liquid = false;
try { liquid = isLiquidGlassAvailable(); } catch {}

/** Liquid Glass real en iOS 26+; en versiones anteriores, desenfoque translúcido. */
export function Glass({ style, radius = 24, children, interactive }: { style?: StyleProp<ViewStyle>; radius?: number; children?: ReactNode; interactive?: boolean }) {
  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} colorScheme="dark" style={[{ borderRadius: radius }, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView intensity={55} tint="dark" style={[{ borderRadius: radius, overflow: 'hidden', backgroundColor: 'rgba(30,30,36,0.55)' }, style]}>
      {children}
    </BlurView>
  );
}

export function IconBtn({ name, onPress, size = 22, color = C.text, bg, box = 44, active, onLongPress }: {
  name: keyof typeof Ionicons.glyphMap; onPress?: () => void; onLongPress?: () => void; size?: number; color?: string; bg?: string; box?: number; active?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={8}
      style={({ pressed }) => ({
        width: box, height: box, borderRadius: box / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: bg ?? (active ? 'rgba(255,45,63,0.22)' : 'rgba(255,255,255,0.09)'),
        opacity: pressed ? 0.6 : 1, transform: [{ scale: pressed ? 0.92 : 1 }],
      })}
    >
      <Ionicons name={name} size={size} color={active ? C.red : color} />
    </Pressable>
  );
}

/** `fill`: la imagen llena el cuadro donde está (centrada y recortada), sin depender de `size`. */
export function Cover({ song, photo, size, radius, icon = 'musical-note', fill }: { song?: Song; photo?: string; size: number; radius?: number; icon?: keyof typeof Ionicons.glyphMap; fill?: boolean }) {
  const uri = song ? coverUri(song) : photoUri(photo);
  const box = fill ? { width: '100%' as const, height: '100%' as const } : { width: size, height: size };
  return (
    <View style={{ ...box, borderRadius: radius ?? size / 2, backgroundColor: '#24242b', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {uri ? <Image source={{ uri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : <Ionicons name={icon} size={size * 0.4} color="#5c5c66" />}
    </View>
  );
}

export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  // la hoja sube con el teclado para que nunca tape el campo de texto
  const [kb, setKb] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const ios = Platform.OS === 'ios';
    const a = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const b = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { a.remove(); b.remove(); setKb(0); };
  }, [visible]);
  const close = () => { Keyboard.dismiss(); onClose(); };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={close} />
      <Glass radius={28} style={{ position: 'absolute', left: 8, right: 8, bottom: 8 + kb, maxHeight: kb ? '60%' : '80%', padding: 18 }}>
        <View style={{ alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', marginBottom: 12 }} />
        {children}
      </Glass>
    </Modal>
  );
}

export const T = ({ children, style, n }: { children: ReactNode; style?: any; n?: number }) => (
  <Text numberOfLines={n} style={[{ color: C.text, fontSize: 15 }, style]}>{children}</Text>
);
