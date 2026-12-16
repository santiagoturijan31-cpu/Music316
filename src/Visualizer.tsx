import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';

/**
 * Ecualizador visual del reproductor, en dos estilos:
 *  - 'waves': olas continuas (columnas muy juntas y redondeadas, simétricas, que fluyen)
 *  - 'bars' : líneas / barras separadas con la punta que cae despacio
 *
 * IMPORTANTE: expo-audio no entrega los datos del audio mientras suena, así que esto NO analiza la música real.
 * Es una animación que sigue el ritmo (pulso por canción) y se detiene al pausar.
 */
export type VizMode = 'waves' | 'bars';

const N = 36; // columnas
const FPS = 30;

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

export function Visualizer({ mode, playing, seed, height, color = '#fff', gains }: {
  mode: VizMode; playing: boolean; seed: string; height: number; color?: string; gains?: number[];
}) {
  const gainsRef = useRef<number[]>(gains || [0, 0, 0, 0, 0]);
  gainsRef.current = gains || [0, 0, 0, 0, 0];
  // una escala por columna (se anima con el driver nativo: solo cambia la transformación)
  const vals = useRef(Array.from({ length: N }, () => new Animated.Value(0.06))).current;
  const level = useRef(new Float32Array(N).fill(0.06));
  const peak = useRef(new Float32Array(N).fill(0.06));
  const peakVals = useRef(Array.from({ length: N }, () => new Animated.Value(0.06))).current;
  const playRef = useRef(playing);
  playRef.current = playing;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const h = hash(seed);
    const bpm = 84 + (h % 56); // 84–139 bpm según la canción
    const phase0 = (h >>> 8) % 1000;
    const t0 = Date.now();
    let energy = 0; // sube al sonar y baja al pausar
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000 + phase0;
      energy += ((playRef.current ? 1 : 0) - energy) * Math.min(1, dt * 4);
      const beat = (t * bpm) / 60;
      const kick = Math.pow(Math.max(0, Math.cos(beat * Math.PI * 2)), 6); // golpe en cada tiempo
      const half = Math.pow(Math.max(0, Math.cos(beat * Math.PI)), 10); // acento cada dos tiempos
      const wave = modeRef.current === 'waves';
      for (let i = 0; i < N; i++) {
        const x = i / (N - 1);
        const mid = 1 - Math.abs(x - 0.5) * 1.1; // el centro se mueve más que los bordes
        let target: number;
        if (wave) {
          const a = Math.sin(t * 2.1 + x * 7 + phase0) * 0.5 + 0.5;
          const b = Math.sin(t * 3.3 - x * 11) * 0.5 + 0.5;
          target = (0.22 + 0.5 * a * b + 0.3 * kick * mid + 0.1 * half) * mid;
        } else {
          // cada barra con su propio ritmo; las graves (izquierda) pegan más fuerte con el golpe
          const r = Math.sin(t * (4 + (i % 7) * 0.9) + i * 1.7) * 0.5 + 0.5;
          const low = 1 - x * 0.7;
          target = 0.12 + 0.45 * r * (0.5 + 0.5 * mid) + 0.4 * kick * low + 0.08 * half;
        }
        // las bandas del menú del ecualizador mueven la altura según la zona (graves a la izquierda, agudos a la derecha)
        const g = gainsRef.current;
        const gp = x * (g.length - 1);
        const g0 = Math.floor(gp);
        const gdb = g[g0] + (g[Math.min(g.length - 1, g0 + 1)] - g[g0]) * (gp - g0);
        target *= Math.max(0.2, 1 + gdb / 16);
        target = 0.06 + Math.max(0, Math.min(1, target)) * 0.94 * energy;
        const cur = level.current[i];
        // sube rápido, baja más despacio
        level.current[i] = cur + (target - cur) * (target > cur ? Math.min(1, dt * 18) : Math.min(1, dt * 7));
        vals[i].setValue(Math.max(0.05, level.current[i]));
        // punta de las barras: cae despacio
        peak.current[i] = Math.max(level.current[i], peak.current[i] - dt * 0.35);
        peakVals[i].setValue(peak.current[i]);
      }
    }, 1000 / FPS);
    return () => clearInterval(id);
  }, [seed]);

  const wave = mode === 'waves';
  const colW = wave ? 5 : 4;
  return (
    <View pointerEvents="none" style={{ height, flexDirection: 'row', alignItems: wave ? 'center' : 'flex-end', justifyContent: 'space-between' }}>
      {vals.map((v, i) => (
        <View key={i} style={{ height, width: colW, justifyContent: wave ? 'center' : 'flex-end', alignItems: 'center' }}>
          <Animated.View
            style={{
              width: colW,
              height,
              borderRadius: colW / 2,
              backgroundColor: color,
              opacity: wave ? 0.55 + 0.4 * (1 - Math.abs(i / (N - 1) - 0.5) * 2) : 0.85,
              transformOrigin: wave ? 'center' : 'bottom',
              transform: [{ scaleY: v }],
            }}
          />
          {!wave && (
            <Animated.View
              style={{
                position: 'absolute',
                bottom: 0,
                width: colW,
                height: 3,
                borderRadius: 2,
                backgroundColor: color,
                opacity: 0.95,
                transform: [{ translateY: peakVals[i].interpolate({ inputRange: [0, 1], outputRange: [0, -(height - 3)] }) }],
              }}
            />
          )}
        </View>
      ))}
    </View>
  );
}
