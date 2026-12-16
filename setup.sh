#!/bin/bash
# Ejecuta en tu Mac, dentro de esta carpeta: bash setup.sh
set -e
cd "$(dirname "$0")"
npm install
echo "Dependencias instaladas. Crea el build nativo con: npx expo run:ios o npx expo run:android"
echo "Para iniciar Metro después: npx expo start --dev-client"
