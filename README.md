# Music316 (Expo Go, iOS)

1. En tu Mac instala Node.js (nodejs.org, versión LTS).
2. En Terminal: `cd` a esta carpeta y corre `bash setup.sh` (crea el proyecto Expo e instala todo con las versiones correctas).
3. `npx expo start` y escanea el QR con la cámara del iPhone (mismo Wi-Fi). Se abre en Expo Go.
   - Si no conecta: `npx expo start --tunnel`.
4. En la app: Biblioteca -> "+" para importar tus mp3 (se copian dentro de la app y se guardan).

## Qué trae
- **Inicio**: playlists de GÉNEROS (cuadros grandes). El "+" crea un género. Solo aquí se importan archivos de música (mp3).
- **Biblioteca**: playlists derivadas de los géneros (el "+" crea una), "Todas las canciones" y los artistas que más escuchas.
- **Gestos** sobre una canción:
  - deslizar a la IZQUIERDA = agregar a **Mi lista**
  - deslizar a la DERECHA = agregar a una playlist de **Biblioteca** (nunca aparecen las de géneros)
  - mantener presionado = eliminar
- **Mi lista**: solo tiene lo que tú agregas; suena después de la canción actual y luego se sigue con la playlist. Se reordena arrastrando el icono de tres rayas (≡), se quita con la X, y tocar una canción la reproduce.
- **Artistas**: cuentan los que más escuchas. Una canción con invitado solo aparece en el invitado si la has escuchado 5 veces o más (ajustable en `GUEST_MIN_PLAYS`, `src/store.ts`).
- **Mixer**: crossfade (0-12 s) con curva de potencia constante y botón "mezclar ahora".
- Reproductor: barra mini + panel; Liquid Glass en iOS 26+; segundo plano y pantalla de bloqueo.

## Límites de Expo Go
- La app solo corre mientras `npx expo start` esté activo en tu Mac (no es una app instalada y independiente).
- No hay ecualizador real (expo-audio no lo expone). El mixer es crossfade.
- Lectura de etiquetas: ID3 de mp3 (título, artista, portada). Otros formatos usan el nombre del archivo ("Artista - Título").
- Si tu Expo Go de la App Store solo acepta un SDK anterior, `create-expo-app` te pregunta cuál usar: elige el compatible con tu Expo Go.
