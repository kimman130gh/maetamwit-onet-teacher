import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEACHER_REMEMBER_PREF_KEY,
  TEACHER_SAVED_EMAIL_KEY,
  clearSavedTeacherEmail,
  createDynamicAuthStorage,
  loadSavedTeacherEmail,
  saveTeacherEmail,
  type StorageLike,
} from '../src/lib/authStorage.ts';

function makeMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(k) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k, v) {
      store.set(k, v);
    },
    removeItem(k) {
      store.delete(k);
    },
    clearMatchingPrefix(prefix: string) {
      for (const k of Array.from(store.keys())) {
        if (k.startsWith(prefix)) store.delete(k);
      }
    },
  };
}

describe('teacher dynamic auth storage (remember me / stay signed in)', () => {
  it('persists auth tokens in localStorage when remember is enabled (default true)', () => {
    const local = makeMemoryStorage();
    const session = makeMemoryStorage();
    const authStorage = createDynamicAuthStorage(local, session);

    assert.equal(authStorage.getRememberPref(), true);
    authStorage.setItem('sb-mpkmxhxvcoowemjfdhcu-auth-token', '{"access_token":"abc"}');

    assert.equal(local.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), '{"access_token":"abc"}');
    assert.equal(session.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), null);
    assert.equal(authStorage.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), '{"access_token":"abc"}');
  });

  it('stores auth tokens only in sessionStorage when remember is disabled and wipes local token', () => {
    const local = makeMemoryStorage();
    const session = makeMemoryStorage();
    const authStorage = createDynamicAuthStorage(local, session);

    local.setItem('sb-mpkmxhxvcoowemjfdhcu-auth-token', '{"access_token":"old"}');
    authStorage.setRememberPref(false);

    assert.equal(local.getItem(TEACHER_REMEMBER_PREF_KEY), 'false');
    assert.equal(local.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), null);

    authStorage.setItem('sb-mpkmxhxvcoowemjfdhcu-auth-token', '{"access_token":"temp"}');
    assert.equal(session.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), '{"access_token":"temp"}');
    assert.equal(local.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), null);
    assert.equal(authStorage.getItem('sb-mpkmxhxvcoowemjfdhcu-auth-token'), '{"access_token":"temp"}');
  });

  it('removes keys from both storages on signOut', () => {
    const local = makeMemoryStorage();
    const session = makeMemoryStorage();
    const authStorage = createDynamicAuthStorage(local, session);

    local.setItem('sb-test-auth-token', 'a');
    session.setItem('sb-test-auth-token', 'b');
    authStorage.removeItem('sb-test-auth-token');

    assert.equal(local.getItem('sb-test-auth-token'), null);
    assert.equal(session.getItem('sb-test-auth-token'), null);
  });

  it('saves and clears teacher email only when requested', () => {
    const local = makeMemoryStorage();
    saveTeacherEmail(local, 'kimman130@maetamwit.ac.th');
    assert.equal(local.getItem(TEACHER_SAVED_EMAIL_KEY), 'kimman130@maetamwit.ac.th');
    assert.equal(loadSavedTeacherEmail(local), 'kimman130@maetamwit.ac.th');

    clearSavedTeacherEmail(local);
    assert.equal(loadSavedTeacherEmail(local), '');
  });
});
