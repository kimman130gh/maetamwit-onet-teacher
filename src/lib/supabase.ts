import { createClient } from '@supabase/supabase-js';
import {
  createDynamicAuthStorage,
  wrapBrowserStorage,
  type StorageLike,
} from './authStorage';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  '';

function createNoopStorage(): StorageLike {
  return {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
}

export const browserLocalStorage: StorageLike =
  typeof window !== 'undefined' ? wrapBrowserStorage(window.localStorage) : createNoopStorage();

const browserSessionStorage: StorageLike =
  typeof window !== 'undefined' ? wrapBrowserStorage(window.sessionStorage) : createNoopStorage();

export const teacherAuthStorage = createDynamicAuthStorage(
  browserLocalStorage,
  browserSessionStorage
);

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabasePublishableKey &&
    !supabaseUrl.includes('YOUR_PROJECT_REF')
);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabasePublishableKey || 'sb_publishable_placeholder',
  {
    auth: {
      storage: teacherAuthStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
