import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const supabaseKey =
  (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY
  )?.trim() || '';

/**
 * Adapter storage sesi yang aman untuk WebView/in-app browser:
 * membungkus localStorage dengan try/catch per method dan fallback Map
 * in-memory agar sesi tidak hilang saat localStorage diblokir/penuh.
 */
function createSafeStorage() {
  const memory = new Map();
  let localAvailable = false;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const testKey = '__gsu_storage_probe__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      localAvailable = true;
    }
  } catch {
    localAvailable = false;
  }

  return {
    getItem(key) {
      if (localAvailable) {
        try {
          const value = window.localStorage.getItem(key);
          if (value !== null) return value;
        } catch {
          localAvailable = false;
        }
      }
      return memory.has(key) ? memory.get(key) : null;
    },
    setItem(key, value) {
      memory.set(key, value);
      if (localAvailable) {
        try {
          window.localStorage.setItem(key, value);
        } catch {
          localAvailable = false;
        }
      }
    },
    removeItem(key) {
      memory.delete(key);
      if (localAvailable) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          localAvailable = false;
        }
      }
    },
  };
}

const safeStorage = createSafeStorage();

let client = null;
let configError = '';

if (supabaseUrl && supabaseKey) {
  try {
    const parsedUrl = new URL(supabaseUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      configError = 'VITE_SUPABASE_URL harus diawali http:// atau https://.';
    } else {
      client = createClient(parsedUrl.origin, supabaseKey, {
        auth: {
          storage: safeStorage,
          persistSession: true,
          autoRefreshToken: true,
        },
      });
    }
  } catch (err) {
    configError = err?.message || 'Format VITE_SUPABASE_URL tidak valid.';
  }
}

export const supabaseConfigError = configError;
export const isSupabaseConfigured = Boolean(client);
export const supabase = client;
