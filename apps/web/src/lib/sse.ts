/**
 * Incremental SSE parser for fetch() ReadableStream bodies.
 * Parses `data: <json>` events separated by blank lines (`\n\n`).
 */
export function parseSseBuffer<T>(buffer: string): { events: T[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const chunks = normalized.split("\n\n");
  const rest = chunks.pop() ?? "";
  const events: T[] = [];

  for (const chunk of chunks) {
    const dataLines = chunk
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) continue;
    const raw = dataLines.join("\n");
    try {
      events.push(JSON.parse(raw) as T);
    } catch {
      // Skip malformed chunk rather than crashing the stream reader.
    }
  }

  return { events, rest };
}

export async function readSseStream<T>(
  response: Response,
  onEvent: (event: T) => void,
): Promise<void> {
  if (!response.body) {
    throw new Error("Response has no readable stream body");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseBuffer<T>(buffer);
      buffer = parsed.rest;
      for (const event of parsed.events) {
        onEvent(event);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const trailing = parseSseBuffer<T>(`${buffer}\n\n`);
      for (const event of trailing.events) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
