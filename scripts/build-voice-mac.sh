#!/bin/bash
# Personal Apple Silicon build. Keep the original shell, apps and profiles intact.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
stage="$(mktemp -d "${TMPDIR:-/tmp}/lh-voice-build.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/source"
# Never trace the installed copy in backup/, personal data, keys, or older
# installers. Leave synthetic sessions and test TLS files out of the trace.
# Source plugins have local dependencies prepared by plugins:setup.
for item in app build components docs electron examples lib native node_modules plugins public scripts skills src; do
    cp -cR "$item" "$stage/source/"
done
cp *.ts *.mjs package.json package-lock.json tsconfig.json components.json core-plugins.json electron-builder.yml LICENSE README.md "$stage/source/"
cd "$stage/source"
export LH_DATA_DIR="$stage/data" LH_AUTH_FILE="$stage/auth.json" NEXT_TELEMETRY_DISABLED=1
printf '{}\n' > "$LH_AUTH_FILE"
mkdir -p dist
xcrun swift native/ChimplearnIcon.swift dist/Chimplearn.iconset
iconutil -c icns dist/Chimplearn.iconset -o dist/Chimplearn.icns
cp dist/Chimplearn.iconset/icon_128x128.png public/chimplearn.png
npm run build
node scripts/build-server.mjs
# The offline smoke test reads this synthetic scan relative to its script.
# Stage it after tracing so it stays outside the packaged server.
mkdir -p tests/fixtures
cp "$root/tests/fixtures/scanned-ccitt.pdf" tests/fixtures/
node scripts/smoke-server.mjs --isolated --study
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx26.0 native/VoiceTranscriber.swift -o dist/VoiceTranscriber
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx26.0 native/StudyPage.swift -o dist/StudyPage
rm tests/fixtures/scanned-ccitt.pdf
rmdir tests/fixtures tests
node scripts/package-voice-mac.mjs
app="dist/voice/mac-arm64/Chimplearn.app"
if [[ -e "$app/Contents/Resources/server/standalone/tests" ]]; then
    echo "Unexpected tests in packaged server" >&2
    exit 1
fi
codesign --verify --deep --strict "$app"
mkdir -p "$root/dist"
out="$(mktemp -d "$root/dist/voice.XXXXXX")"
ditto "$app" "$out/Chimplearn.app"
echo "Ready at $out/Chimplearn.app"
