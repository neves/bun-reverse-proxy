export const hopByHop = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export function endToEndHeaders(source: Headers): Headers {
  const headers = new Headers(source);
  for (const name of hopByHop) headers.delete(name);
  // RFC 9110 Connection options are tokens. Ignore malformed options and empty list items.
  for (const option of source.get("connection")?.split(",") ?? []) {
    const name = option.trim();
    if (/^[!#$%&'*+.^_`|~a-zA-Z0-9-]+$/.test(name)) headers.delete(name);
  }
  return headers;
}
