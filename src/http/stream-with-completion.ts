/** Hold the request slot until the body ends, fails or is cancelled by the client. */
export function streamWithCompletion(
  source: ReadableStream<Uint8Array>,
  onComplete: () => void,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (cancelled) return;
        if (!chunk.done) {
          controller.enqueue(chunk.value);
          return;
        }
        controller.close();
      } catch (error) {
        // A failed read may reject after cancel() has taken over completion.
        if (cancelled) return;
        controller.error(error);
      }
      onComplete();
    },
    async cancel(reason) {
      // Cancelling the reader also resolves any pending read.
      cancelled = true;
      try {
        await reader.cancel(reason);
      } finally {
        onComplete();
      }
    },
  });
}
