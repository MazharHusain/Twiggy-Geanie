export const CHAT_HISTORY_KEY = "twiggy_recent_chats_v1";
export const CHAT_HISTORY_EVENT = "twiggy:chat-history-updated";
export const ACTIVE_CHAT_EVENT = "twiggy:active-chat-selected";

export interface SavedChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
  messages: SavedChatMessage[];
}

const MAX_THREADS = 25;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function makeTitle(firstMessage: string): string {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 38 ? `${cleaned.slice(0, 37).trimEnd()}…` : cleaned;
}

export function loadChatThreads(): ChatThreadSummary[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(CHAT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is ChatThreadSummary =>
          Boolean(
            t &&
              typeof t === "object" &&
              typeof (t as ChatThreadSummary).id === "string" &&
              typeof (t as ChatThreadSummary).title === "string" &&
              typeof (t as ChatThreadSummary).updatedAt === "number" &&
              Array.isArray((t as ChatThreadSummary).messages),
          ),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function saveChatThreads(threads: ChatThreadSummary[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(
      CHAT_HISTORY_KEY,
      JSON.stringify(threads.slice(0, MAX_THREADS)),
    );
    window.dispatchEvent(new CustomEvent(CHAT_HISTORY_EVENT));
  } catch {
    // Ignore quota errors gracefully.
  }
}

export function upsertChatThread(threadId: string, messages: SavedChatMessage[]): void {
  if (!threadId || messages.length === 0) return;
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return;

  const threads = loadChatThreads();
  const existingIdx = threads.findIndex((t) => t.id === threadId);
  const updated: ChatThreadSummary = {
    id: threadId,
    title: existingIdx >= 0 ? threads[existingIdx]!.title : makeTitle(firstUser.text),
    updatedAt: Date.now(),
    messages: messages.map((m) => ({ id: m.id, role: m.role, text: m.text })),
  };

  if (existingIdx >= 0) {
    threads.splice(existingIdx, 1);
  }
  threads.unshift(updated);
  saveChatThreads(threads);
}

export function deleteChatThread(threadId: string): void {
  const next = loadChatThreads().filter((t) => t.id !== threadId);
  saveChatThreads(next);
}

export function getChatThread(threadId: string): ChatThreadSummary | null {
  return loadChatThreads().find((t) => t.id === threadId) ?? null;
}
