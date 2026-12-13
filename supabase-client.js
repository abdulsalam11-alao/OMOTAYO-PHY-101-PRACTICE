(() => {
  const config = window.SUPABASE_CONFIG || {};
  let client = null;
  let error = 'Supabase is not configured. Add the project URL and public key to supabase-config.js.';

  if (typeof config.url === 'string' && config.url.startsWith('https://') &&
      typeof config.anonKey === 'string' && config.anonKey.length > 20 &&
      !config.url.includes('YOUR-PROJECT') && !config.anonKey.includes('YOUR_SUPABASE')) {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      try {
        client = window.supabase.createClient(config.url, config.anonKey);
        error = '';
      } catch (err) {
        error = 'Supabase configuration is invalid. Check supabase-config.js.';
      }
    } else {
      error = 'The Supabase library did not load. Check your internet connection and reload.';
    }
  }

  window.PHY101_SUPABASE = { client, error };
})();
