#!/bin/sh
# Generate the extension's signing key (once) and print the manifest "key" + extension ID.
# The key is private: keep it safe, never commit or share it. It lives outside the
# extension folder, because Chrome warns about a key file inside an unpacked extension
# (and anything in that folder could end up in a zip). Override with KEY=/path/key.pem.
set -e
KEY=${KEY:-$HOME/.config/rogger-enhancements/key.pem}
mkdir -p "$(dirname "$KEY")"
[ -f "$KEY" ] || (umask 077 && openssl genrsa -out "$KEY" 2048 2>/dev/null)
PUB=$(openssl rsa -in "$KEY" -pubout -outform DER 2>/dev/null | base64 | tr -d '\n')
ID=$(openssl rsa -in "$KEY" -pubout -outform DER 2>/dev/null | shasum -a 256 | head -c 32 | tr '0-9a-f' 'a-p')
echo "manifest key: $PUB"
echo "extension id: $ID"
