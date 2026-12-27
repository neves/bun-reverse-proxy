#!/bin/sh

(
  set -eu
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) echo "Unsupported operating system" >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) echo "Unsupported architecture" >&2; exit 1 ;;
  esac

  base="https://github.com/neves/bun-reverse-proxy/releases/latest/download"
  archive="bun-reverse-proxy-$os-$arch.tar.gz"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  cd "$tmp"
  curl -fsSLO "$base/$archive"
  curl -fsSLO "$base/SHA256SUMS"
  awk -v file="$archive" '$2 == file' SHA256SUMS > checksum
  if [ ! -s checksum ]; then
    echo "Missing checksum for $archive" >&2
    exit 1
  fi
  if command -v sha256sum >/dev/null; then
    sha256sum -c checksum
  else
    shasum -a 256 -c checksum
  fi
  tar -xzf "$archive" bun-reverse-proxy
  mkdir -p "$HOME/.local/bin"
  install -m 755 bun-reverse-proxy "$HOME/.local/bin/bun-reverse-proxy"
  echo "Installed $HOME/.local/bin/bun-reverse-proxy"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) echo 'Add ~/.local/bin to your PATH with export PATH="$HOME/.local/bin:$PATH"' ;;
  esac
)
