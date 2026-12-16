# Music316 (build nativo, iOS y Android)

1. En tu Mac instala Node.js (nodejs.org, versión LTS).
2. En Terminal, dentro de esta carpeta, corre `bash setup.sh` para instalar las dependencias.
3. Genera e instala el build nativo con `npx expo run:ios` o `npx expo run:android`; para desarrollo, luego usa `npx expo start --dev-client`.
   - Si Metro no conecta: `npx expo start --dev-client --tunnel`.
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
- Reproductor: barra mini + panel; Liquid Glass en iOS 26+; ecualizador de cinco bandas en tiempo real, segundo plano y controles de pantalla bloqueada.

## Novedades
- **Artistas más escuchados**: salen por lo que escuchas, por canciones que pones en playlists de Biblioteca y por artistas que buscas y abres (pesos en `src/store.ts`). Nada aleatorio. Biblioteca tiene buscador de artistas.
- **Foto de artista automática** (Deezer, necesita internet; nunca pisa una foto que elegiste tú) y sección **Álbumes** armada con la etiqueta de álbum del mp3.
- **Duplicados**: al importar se comparan título limpio + artista y tamaño del archivo; al abrir la app se juntan los duplicados que ya tenías.
- **Reproductor**: el color de la portada (desenfocada) es el fondo; botón de **letras sincronizadas** (karaoke, LRCLIB). Tocar una línea salta a ese momento.
- **Búsqueda**: tocar una canción buscada sigue con la lista completa y limpia la búsqueda; abrir el reproductor también la quita.
- La barra mini desaparece tras 2 min en pausa con el reproductor cerrado (`MINI_HIDE_MS` en `src/Player.tsx`).

## Diseño y navegación
- **Inicio**: mantén presionada una playlist principal y arrástrala a otro lugar (si llegas al borde, la pantalla se desplaza sola). Un toque corto la abre.
- **Pestañas**: cada una recuerda su pantalla (playlist, artista, álbum). Tocar la pestaña en la que ya estás regresa a su inicio.
- **Biblioteca**: el buscador encuentra artistas y álbumes. El perfil del artista muestra sus álbumes debajo.
- **Reproductor**: fondo en degradado continuo con el color de la portada, controles sin círculos y letras a pantalla casi completa con desvanecido en los bordes.

## Pantalla de bloqueo
- `expo-media-control` conecta siguiente / anterior / pausa / progreso de la pantalla bloqueada, el Centro de control y los audífonos.
- Requiere instalar el build nativo; Expo Go no incluye estos módulos.

## Audio nativo
- El ecualizador usa filtros de audio reales; la reproducción y el crossfade pasan por React Native Audio API.
- Este motor requiere un build nativo. Expo Go no incluye el módulo y no puede aplicar el EQ ni manejar las teclas de pantalla bloqueada de esta app.
- El mixer conserva el crossfade entre canciones.
- Lectura de etiquetas: ID3 de mp3 (título, artista, portada). Otros formatos usan el nombre del archivo ("Artista - Título").
