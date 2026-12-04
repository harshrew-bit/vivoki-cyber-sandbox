const ACTIVE_ATTEMPT_STORAGE_KEY = "cloudvault.active_attempt_id";

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getStoredAttemptId(): string | null {
  const storage = getBrowserStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(ACTIVE_ATTEMPT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const trimmed = raw.trim();
    if (!trimmed || !/^[A-Za-z0-9._-]+$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function setStoredAttemptId(attemptId: string): void {
  const trimmed = attemptId.trim();
  if (!trimmed || !/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    return;
  }
  const storage = getBrowserStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(ACTIVE_ATTEMPT_STORAGE_KEY, trimmed);
  } catch {
    // Storage quota or privacy mode; non-fatal because URL remains authoritative.
  }
}

export function clearStoredAttemptId(): void {
  const storage = getBrowserStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(ACTIVE_ATTEMPT_STORAGE_KEY);
  } catch {
    // Ignore storage restriction errors cleanly.
  }
}
