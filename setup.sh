#!/bin/bash
# Ejecuta en tu Mac, dentro de esta carpeta:  bash setup.sh
set -e
cd "$(dirname "$0")"
TMP=$(mktemp -d)
npx create-expo-app@latest "$TMP/app" --template blank-typescript --yes
cp "$TMP/app/package.json" "$TMP/app/tsconfig.json" "$TMP/app/app.json" . 2>/dev/null || true
cp -R "$TMP/app/assets" . 2>/dev/null || true
cp "$TMP/app/index.ts" . 2>/dev/null || true
rm -rf "$TMP"
npm install
npx expo install expo-audio expo-glass-effect expo-blur expo-document-picker expo-file-system expo-image-picker react-native-gesture-handler react-native-safe-area-context @expo/vector-icons
python3 - <<'PY'
import json
p=json.load(open('app.json'))
e=p['expo']
e['name']='Music316'; e['slug']='music316'; e['userInterfaceStyle']='dark'
e.setdefault('ios',{})['infoPlist']={'UIBackgroundModes':['audio']}
json.dump(p,open('app.json','w'),indent=2)
PY
echo "Listo. Ahora: npx expo start   y escanea el QR con la camara del iPhone (Expo Go)."
