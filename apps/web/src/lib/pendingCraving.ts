export const PENDING_CRAVING_KEY = "twiggy_pending_craving";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function savePendingCraving(text: string, storage: StorageLike | null = defaultStorage()): boolean {
  const trimmed = text.trim();
  if (!trimmed || !storage) return false;
  try {
    storage.setItem(PENDING_CRAVING_KEY, trimmed);
    return true;
  } catch {
    return false;
  }
}

export function hasPendingCraving(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    const val = storage.getItem(PENDING_CRAVING_KEY);
    return Boolean(val && val.trim().length > 0);
  } catch {
    return false;
  }
}

export function consumePendingCraving(storage: StorageLike | null = defaultStorage()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_CRAVING_KEY);
    storage.removeItem(PENDING_CRAVING_KEY);
    const trimmed = raw?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}
