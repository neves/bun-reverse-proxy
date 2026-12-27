# Bun reverse proxy

Forward HTTP requests to a destination supplied in the request path. The proxy streams response bodies, defaults to HTTPS, and returns redirects to the client.

```text
http://127.0.0.1:1064/example.com/api?x=1  →  https://example.com/api?x=1
```

> [!WARNING]
> The proxy listens on all interfaces and accepts requests without authentication. Restrict access to trusted clients before starting it. Admin credentials protect only the logs.

## Installation

Choose [Homebrew](#homebrew), [mise](#mise), [curl](#curl), or a [manual download](#manual-download). The standalone binaries include the runtime. You only need Bun to [build from source](#build-from-source).

### Homebrew

On macOS or Linux, install from the [neves Homebrew tap](https://github.com/neves/homebrew-tap) with the following command.

```sh
brew install neves/tap/bun-reverse-proxy
```

To update later, run `brew update && brew upgrade neves/tap/bun-reverse-proxy`.

### mise

With [mise](https://mise.jdx.dev/getting-started.html) activated in your shell, install a specific version globally:

```sh
mise use --global github:neves/bun-reverse-proxy@0.0.1
```

To run once without changing your global configuration:

```sh
mise exec github:neves/bun-reverse-proxy@0.0.1 -- bun-reverse-proxy
```

### curl

On Linux or macOS, paste this block into a POSIX shell. It detects the platform, verifies the SHA-256 checksum, and installs the executable in `~/.local/bin` without `sudo`.

```sh
(
  set -eu
  version=v0.0.1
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

  base="https://github.com/neves/bun-reverse-proxy/releases/download/$version"
  archive="bun-reverse-proxy-$os-$arch.tar.gz"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  cd "$tmp"
  curl -fsSLO "$base/$archive"
  curl -fsSLO "$base/SHA256SUMS"
  awk -v file="$archive" '$2 == file' SHA256SUMS > checksum
  if command -v sha256sum >/dev/null; then
    sha256sum -c checksum
  else
    shasum -a 256 -c checksum
  fi
  tar -xzf "$archive" bun-reverse-proxy
  mkdir -p "$HOME/.local/bin"
  install -m 755 bun-reverse-proxy "$HOME/.local/bin/bun-reverse-proxy"
)
```

If your shell cannot find the command, add this line to your shell profile and reload it:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

### Manual download

Download the archive for your system, compare its digest with [SHA256SUMS](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/SHA256SUMS), and extract the executable into a directory on your `PATH`. On Windows, the executable is `bun-reverse-proxy.exe`.

| Platform | x64                                                                                                                   | ARM64                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Linux    | [x64.tar.gz](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-linux-x64.tar.gz)  | [arm64.tar.gz](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-linux-arm64.tar.gz)  |
| macOS    | [x64.tar.gz](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-darwin-x64.tar.gz) | [arm64.tar.gz](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-darwin-arm64.tar.gz) |
| Windows  | [x64.zip](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-windows-x64.zip)      | [arm64.zip](https://github.com/neves/bun-reverse-proxy/releases/download/v0.0.1/bun-reverse-proxy-windows-arm64.zip)      |

## Quick start

Start the server in the foreground:

```sh
bun-reverse-proxy
```

In another terminal, check that the server returns `OK`, then send a request through it:

```sh
curl http://127.0.0.1:1064/up
curl 'http://127.0.0.1:1064/https://example.com/?page=1'
```

## Configuration and security

The proxy forwards client headers such as `Authorization` and `Cookie` to the destination. Send credentials only to hosts you trust. DNS validation and the upstream connection use separate lookups, so DNS rebinding remains a risk. See [TODO.md](TODO.md) for outstanding security work.

| Variable                       | Default | Purpose                                                             |
| ------------------------------ | ------- | ------------------------------------------------------------------- |
| `PORT`                         | `1064`  | Listen port                                                         |
| `PROXY_TIMEOUT_MS`             | `15000` | Upstream fetch timeout in milliseconds                              |
| `MAX_PARALLEL_CONNECTIONS`     | `4`     | Concurrent proxy requests, including streaming responses            |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Unset   | Set both to enable Basic authentication for `GET /admin/logs.jsonl` |

`GET /up` returns `OK` without forwarding or logging. The admin endpoint returns the latest 1,000 log entries in JSON Lines format.

The user service in [proxy.service](proxy.service) assumes a checkout at `~/Work/bun-reverse-proxy` and a mise installation of Bun. Deploy `proxy.ts` together with `src/`. Keep admin credentials in a protected `~/.config/proxy/admin.env` file.

## Build from source

The checked-in [mise.toml](mise.toml) pins Bun 1.5.0. Review the configuration before trusting it.

```sh
git clone https://github.com/neves/bun-reverse-proxy.git
cd bun-reverse-proxy
mise trust
mise install
bun install --frozen-lockfile
bun run verify
bun run build
```

Run `./dist/bun-reverse-proxy` or start directly from TypeScript with `bun run proxy.ts`. The build uses Bun's experimental `--aot` and `--trim` options to compile machine code and remove unused runtime APIs. AOT requires a native build on each target.

## Releases

Set the version in `package.json`, commit it, and push a matching tag such as `v0.0.1`. The [release workflow](.github/workflows/release.yml) checks the version and runs the test suite, builds on six native runners, and checks each executable against the health and private-address endpoints. GitHub publishes the archives and checksums only after every build passes.

## Development

```sh
bun run verify
```

The verification script checks formatting, runs type-aware linting and TypeScript checks, and runs the full suite with coverage. Bun enforces 100% line and function coverage in coverage runs.

| Command               | Purpose                                             |
| --------------------- | --------------------------------------------------- |
| `bun fmt`             | Format files in place                               |
| `bun fmt --check`     | Check formatting without writing                    |
| `bun lint`            | Lint source and tests, failing on warnings          |
| `bun check`           | Type-check source and tests                         |
| `bun test`            | Run tests, optionally passing a file or test filter |
| `bun test --coverage` | Run the full suite with coverage thresholds         |

[proxy.ts](proxy.ts) starts the server and re-exports the public API. Each top-level function lives in its own module under `src/`. [proxy.test.ts](proxy.test.ts) covers routing and HTTP integration. The suites under `test/` cover individual components. Tests use local servers and controlled DNS answers.
