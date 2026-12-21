import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';

import { supabaseAuthStorageAdapter } from '../storage/mmkv';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

function readSupabaseConfig(): { url: string; anonKey: string } | null {
  // Use direct static property access so Expo/Metro can inline EXPO_PUBLIC_* values.
  const rawEnvUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const rawEnvAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  const extra = Constants.expoConfig?.extra as
    | { supabaseUrl?: unknown; supabaseAnonKey?: unknown }
    | undefined;
  const rawExtraUrl = extra?.supabaseUrl;
  const rawExtraAnonKey = extra?.supabaseAnonKey;

  const url =
    typeof rawEnvUrl === 'string' && rawEnvUrl.trim().length > 0
      ? rawEnvUrl.trim()
      : typeof rawExtraUrl === 'string'
        ? rawExtraUrl.trim()
        : '';
  const anonKey =
    typeof rawEnvAnonKey === 'string' && rawEnvAnonKey.trim().length > 0
      ? rawEnvAnonKey.trim()
      : typeof rawExtraAnonKey === 'string'
        ? rawExtraAnonKey.trim()
        : '';

  if (!url || !anonKey) {
    return null;
  }
  if (!url.startsWith('https://') && !url.startsWith('http://')) {
    return null;
  }
  return { url, anonKey };
}

/**
 * Returns `true` when public Supabase environment variables are present and valid.
 * Never throws when unconfigured (offline/dev startup safe).
 */
export function isSupabaseConfigured(): boolean {
  return readSupabaseConfig() !== null;
}

/**
 * Lazily initializes and returns the singleton Supabase client backed by the
 * AES-256 encrypted `fitpingi.auth-session` MMKV v4 store, or `null` when
 * `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` are unset.
 */
export function getSupabaseClientOrNull(): SupabaseClient | null {
  const config = readSupabaseConfig();
  if (!config) {
    return null;
  }

  const configKey = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedConfigKey === configKey) {
    return cachedClient;
  }

  cachedClient = createClient(config.url, config.anonKey, {
    auth: {
      storage: supabaseAuthStorageAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  cachedConfigKey = configKey;
  return cachedClient;
}

/**
 * Returns the configured Supabase client or throws a clear error when missing.
 */
export function getSupabaseClient(): SupabaseClient {
  const client = getSupabaseClientOrNull();
  if (!client) {
    throw new Error(
      'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
    );
  }
  return client;
}
