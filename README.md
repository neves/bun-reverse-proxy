# Bun reverse proxy

The proxy reads the destination URL from the request path and defaults to HTTPS when the scheme is missing. For example, `/example.com/api?x=1` forwards to `https://example.com/api?x=1`. Redirects are returned to the client.

## Install with mise

Install [mise](https://mise.jdx.dev/getting-started.html) and activate it in your shell. Then install the standalone binary from GitHub Releases. No separate Bun installation is required.

```sh
mise use --global github:neves/bun-reverse-proxy@0.0.1
bun-reverse-proxy
```

To run once without updating your global configuration, use:

```sh
mise exec github:neves/bun-reverse-proxy@0.0.1 -- bun-reverse-proxy
```

You can also download a [release archive](https://github.com/neves/bun-reverse-proxy/releases/latest), verify its SHA-256 digest against `SHA256SUMS`, and extract the executable into a directory on your `PATH`.

| Platform | x64                 | ARM64                 |
| -------- | ------------------- | --------------------- |
| Linux    | `linux-x64.tar.gz`  | `linux-arm64.tar.gz`  |
| macOS    | `darwin-x64.tar.gz` | `darwin-arm64.tar.gz` |
| Windows  | `windows-x64.zip`   | `windows-arm64.zip`   |

Each filename starts with `bun-reverse-proxy-`. On Windows the executable is `bun-reverse-proxy.exe`.

## Try it

In another terminal, check the server and send a request through it.

```sh
curl http://127.0.0.1:1064/up
curl 'http://127.0.0.1:1064/https://example.com/?page=1'
```

## Configuration and security

The server listens on all interfaces. Restrict network access to trusted clients. Admin credentials protect only the logs. DNS validation and the upstream connection use separate lookups, so DNS rebinding remains a risk. See [TODO.md](TODO.md) for outstanding security work.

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
