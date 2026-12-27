import { forwardedResponseHeaders } from "./forwarded-response-headers";
import { streamWithCompletion } from "./stream-with-completion";

export function proxyResponse(
  response: Response,
  onComplete?: (headers: Headers) => void,
): Response {
  const headers = forwardedResponseHeaders(response.headers);
  const { status, statusText, body } = response;
  const init = { status, statusText, headers };

  if (!body) {
    onComplete?.(headers);
    return new Response(null, init);
  }
  return new Response(
    onComplete ? streamWithCompletion(body, () => onComplete(headers)) : body,
    init,
  );
}
