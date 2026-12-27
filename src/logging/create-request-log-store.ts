export function createRequestLogStore(maxLines = 1_000): {
  append: (line: string) => void;
  read: () => string;
} {
  const lines: string[] = [];
  const limit = Number.isSafeInteger(maxLines) && maxLines > 0 ? maxLines : 1_000;
  return {
    append(line) {
      lines.push(line);
      if (lines.length > limit) lines.splice(0, lines.length - limit);
    },
    read() {
      return lines.length ? `${lines.join("\n")}\n` : "";
    },
  };
}
