/**
 * Dynamic Expo config wrapper around `app.json`.
 * Preserves all static config (including EAS `extra.eas.projectId`) while
 * injecting public Supabase client values into `extra` as a reliable fallback
 * alongside `process.env.EXPO_PUBLIC_*` Babel inlining.
 */
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...(config.extra ?? {}),
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  },
});
