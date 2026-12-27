/** The path after the first slash is the target URL, including its query string. */
export function targetFromRequest(request: Request): URL {
  const incoming = new URL(request.url);
  const text = incoming.pathname.slice(1) + incoming.search;
  if (!text) throw new Error("Target URL is missing from request path");

  const hasProtocol = /^https?:\/\//i.test(text);
  if (!hasProtocol && /^[a-z][a-z\d+.-]*:/i.test(text)) {
    throw new Error("Target must use http or https");
  }
  const target = new URL(hasProtocol ? text : `https://${text}`);
  if (target.username || target.password) throw new Error("Target URL credentials are not allowed");
  return target;
}
