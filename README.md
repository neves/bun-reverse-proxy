# Bun reverse proxy

Single-file reverse proxy implemented with Bun. The destination URL is supplied as the request path; targets without a scheme default to HTTPS.

## Run

```sh
bun run proxy.ts
```

Configuration:

- `PORT` — listen port (default: `1064`)
- `PROXY_TIMEOUT_MS` — upstream timeout (default: `15000`)
- `MAX_PARALLEL_CONNECTIONS` — maximum concurrent proxy requests (default: `4`)
- `ADMIN_USER` and `ADMIN_PASSWORD` — enable `GET /admin/logs.jsonl`, protected with HTTP Basic authentication

The service unit is in `proxy.service`. Configure admin credentials through a protected environment file; do not commit credentials.

## Tests

```sh
bun test proxy.test.ts
```
