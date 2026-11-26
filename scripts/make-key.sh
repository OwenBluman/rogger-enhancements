#!/bin/sh
# Generate the extension's signing key (once) and print the manifest "key" + extension ID.
# key.pem is private: keep it safe, never commit or share it (it's in .gitignore).
set -e
cd "$(dirname "$0")/.."
[ -f key.pem ] || openssl genrsa -out key.pem 2048 2>/dev/null
PUB=$(openssl rsa -in key.pem -pubout -outform DER 2>/dev/null | base64 | tr -d '\n')
ID=$(openssl rsa -in key.pem -pubout -outform DER 2>/dev/null | shasum -a 256 | head -c 32 | tr '0-9a-f' 'a-p')
echo "manifest key: $PUB"
echo "extension id: $ID"
