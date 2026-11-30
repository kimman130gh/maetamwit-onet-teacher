export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clearMatchingPrefix?: (prefix: string) => void;
}

export const TEACHER_REMEMBER_PREF_KEY = 'maetamwit_teacher_remember_v1';
export const TEACHER_SAVED_EMAIL_KEY = 'maetamwit_teacher_email_v1';

export interface DynamicAuthStorage {
  getRememberPref(): boolean;
  setRememberPref(remember: boolean): void;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function wrapBrowserStorage(storage: Storage): StorageLike {
  return {
    getItem: (k) => storage.getItem(k),
    setItem: (k, v) => storage.setItem(k, v),
    removeItem: (k) => storage.removeItem(k),
    clearMatchingPrefix: (prefix) => {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith(prefix)) keysToDelete.push(key);
      }
      for (const key of keysToDelete) storage.removeItem(key);
    },
  };
}

export function createDynamicAuthStorage(
  local: StorageLike,
  session: StorageLike
): DynamicAuthStorage {
  const getRememberPref = (): boolean => {
    return local.getItem(TEACHER_REMEMBER_PREF_KEY) !== 'false';
  };

  const setRememberPref = (remember: boolean): void => {
    local.setItem(TEACHER_REMEMBER_PREF_KEY, remember ? 'true' : 'false');
    if (!remember) {
      local.clearMatchingPrefix?.('sb-');
    }
  };

  const getItem = (key: string): string | null => {
    if (getRememberPref()) {
      return local.getItem(key) ?? session.getItem(key);
    }
    return session.getItem(key);
  };

  const setItem = (key: string, value: string): void => {
    if (getRememberPref()) {
      local.setItem(key, value);
      session.removeItem(key);
    } else {
      session.setItem(key, value);
      local.removeItem(key);
    }
  };

  const removeItem = (key: string): void => {
    local.removeItem(key);
    session.removeItem(key);
  };

  return {
    getRememberPref,
    setRememberPref,
    getItem,
    setItem,
    removeItem,
  };
}

export function saveTeacherEmail(local: StorageLike, email: string): void {
  const trimmed = email.trim();
  if (trimmed) {
    local.setItem(TEACHER_SAVED_EMAIL_KEY, trimmed);
  }
}

export function loadSavedTeacherEmail(local: StorageLike): string {
  return local.getItem(TEACHER_SAVED_EMAIL_KEY) || '';
}

export function clearSavedTeacherEmail(local: StorageLike): void {
  local.removeItem(TEACHER_SAVED_EMAIL_KEY);
}
