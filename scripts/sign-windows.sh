#!/usr/bin/env bash
set -euo pipefail
export PATH="$PATH:$HOME/.local/bin"

input=${1:?Usage: bash scripts/sign-windows.sh path/to/HeartReadr-VERSION-windows-x64-setup.exe}
name=$(basename "$input")
[[ $# == 1 && -f "$input" && "$name" =~ ^HeartReadr-[0-9][0-9A-Za-z.+-]*-windows-x64-setup\.exe$ ]] ||
    { echo "Expected one HeartReadr Windows installer" >&2; exit 1; }
repo=$(cd "$(dirname "$0")/.." && pwd)
cert="$repo/HeartReadr-signing.pem"
key=${HEARTREADR_KEY_FILE:-"$HOME/.config/heartreadr/windows-signing/private.pem"}
out="$repo/dist-release/signed"
[[ ! -e "$out" ]] || { echo "Move $out before signing again" >&2; exit 1; }
mkdir -p "$repo/dist-release"
stage=$(mktemp -d "$repo/dist-release/.signing.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT

osslsigncode sign -certs "$cert" -key "$key" -h sha256 -n HeartReadr \
    -in "$input" -out "$stage/$name"
cd "$stage"
osslsigncode verify -CAfile "$cert" -in "$name"
openssl x509 -in "$cert" -outform DER -out HeartReadr-signing.cer

# Cover every byte, including the Authenticode certificate table.
openssl dgst -sha256 -sign "$key" -out "$name.sig" "$name"
openssl dgst -sha256 -verify <(openssl x509 -in "$cert" -pubkey -noout) \
    -signature "$name.sig" "$name"
shasum -a 256 "$name" "$name.sig" HeartReadr-signing.cer > SHA256SUMS.txt
cat SHA256SUMS.txt
mv "$stage" "$out"
