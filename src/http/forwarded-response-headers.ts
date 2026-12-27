import { endToEndHeaders } from "./end-to-end-headers";

export function forwardedResponseHeaders(source: Headers): Headers {
  const headers = endToEndHeaders(source);
  headers.delete("content-length");
  return headers;
}
