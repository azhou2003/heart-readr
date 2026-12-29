#!/bin/bash
set -euo pipefail

if [[ "$(uname -sm)" != "Darwin arm64" ]]; then
    echo "Build HeartReadr's macOS package on Apple silicon." >&2
    exit 1
fi

repo=$(cd "$(dirname "$0")/.." && pwd)
output=$(mkdir -p "${1:-$repo/dist-release}" && cd "${1:-$repo/dist-release}" && pwd)
cd "$repo"

version=$(node -p "require('./src-tauri/tauri.conf.json').version")
name="HeartReadr-${version}-macos-arm64"
identity=${APPLE_SIGNING_IDENTITY:--}
if [[ "$identity" != "-" ]]; then
    : "${HEARTREADR_NOTARY_PROFILE:?Set a notarytool Keychain profile for a signed release}"
fi
if [[ -e "$output/$name.dmg" ]]; then
    echo "Move the existing $output/$name.dmg before rebuilding." >&2
    exit 1
fi

stage=$(mktemp -d "$output/.macos-package.XXXXXX")
trap 'rm -rf "$stage"' EXIT
package="$stage/image/HeartReadr"
app="$package/HeartReadr.app"
runtime="$app/Contents/Resources/Runtime"

npm run tauri icon -- icon/heartreader-icon.png --output "$stage/icons"
config=$(node -e 'console.log(JSON.stringify({bundle: {active: true, icon: process.argv.slice(1), macOS: {minimumSystemVersion: "15.0"}}}))' "$stage/icons/icon.icns" "$stage/icons/icon.png")
export MACOSX_DEPLOYMENT_TARGET=15.0
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$repo/src-tauri/target}"
export CARGO_TARGET_DIR=$(mkdir -p "$CARGO_TARGET_DIR" && cd "$CARGO_TARGET_DIR" && pwd)
env -u APPLE_SIGNING_IDENTITY npm run tauri build -- --bundles app --features packaged --config "$config"
mkdir -p "$package"
ditto "$CARGO_TARGET_DIR/release/bundle/macos/HeartReadr.app" "$app"

mkdir -p "$runtime/worker"
python_archive='cpython-3.13.18%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz'
curl --fail --location --retry 3 --output "$stage/python.tar.gz" \
    "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/$python_archive"
(cd "$stage" && echo 'd48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8  python.tar.gz' | shasum -a 256 --check)
tar -xzf "$stage/python.tar.gz" -C "$runtime"
python="$runtime/python/bin/python3"
"$python" -m pip install --disable-pip-version-check --no-compile -r worker/requirements-paddle.txt
cp worker/{jobs,main,ocr,tracking}.py "$runtime/worker"
cp LICENSE "$app/Contents/Resources/HeartReadr-LICENSE.txt"

# Sign the actual native libraries and executables before sealing the outer app.
"$python" - "$runtime/python" "$identity" <<'PY'
from pathlib import Path
import subprocess
import sys

root = Path(sys.argv[1])
identity = sys.argv[2]
options = [] if identity == "-" else ["--timestamp", "--options", "runtime"]
for path in root.rglob("*"):
    if path.is_symlink() or not path.is_file():
        continue
    with path.open("rb") as binary:
        magic = binary.read(4)
    if magic in {b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"}:
        subprocess.run(["codesign", "--force", "--sign", identity, *options, path], check=True)
PY

if [[ "$identity" = "-" ]]; then
    codesign --force --sign - "$app"
else
    codesign --force --sign "$identity" --timestamp --options runtime "$app"
fi
codesign --verify --deep --strict "$app"

hdiutil create -ov -fs HFS+ -format UDZO -volname HeartReadr -srcfolder "$stage/image" "$stage/$name.dmg"
if [[ "$identity" != "-" ]]; then
    codesign --sign "$identity" --timestamp "$stage/$name.dmg"
    xcrun notarytool submit "$stage/$name.dmg" --keychain-profile "$HEARTREADR_NOTARY_PROFILE" --wait
    xcrun stapler staple "$stage/$name.dmg"
    xcrun stapler validate "$stage/$name.dmg"
fi
hdiutil verify "$stage/$name.dmg"
mv "$stage/$name.dmg" "$output/$name.dmg"
