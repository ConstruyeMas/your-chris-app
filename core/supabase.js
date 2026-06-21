(function (window) {
  const ChrisApp = window.ChrisApp || (window.ChrisApp = {});

  // Crea (una sola vez) el cliente Supabase del navegador a partir de
  // config/supabase.public.json. url + anonKey son publicos por diseño:
  // la seguridad la da Row Level Security en la base, no el secreto del cliente.
  let clientPromise = null;
  let lastError = null;

  async function loadPublicConfig() {
    // 1) Endpoint del servidor (config por variables de entorno en hosting).
    try {
      const res = await window.fetch("./api/public-config", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.supabaseUrl) {
          return { url: data.supabaseUrl, anonKey: data.supabaseAnonKey };
        }
      }
    } catch (error) {
      // sin servidor (ej. GitHub Pages): caemos al archivo estatico.
    }

    // 2) Archivo estatico (dev / hosting estatico).
    const res = await window.fetch("./config/supabase.public.json", { cache: "no-store" });
    if (!res.ok) {
      throw new Error("No se pudo cargar la configuracion publica de Supabase (HTTP " + res.status + ").");
    }
    return res.json();
  }

  function isPlaceholder(value) {
    return !value || /PEGA-AQUI|TU-PROYECTO|TU-ANON|xxxx/i.test(value);
  }

  function getClient() {
    if (!clientPromise) {
      clientPromise = (async () => {
        if (!window.supabase || typeof window.supabase.createClient !== "function") {
          throw new Error("La libreria supabase-js no cargo (revisa el CDN).");
        }

        const cfg = await loadPublicConfig();

        if (isPlaceholder(cfg.url) || isPlaceholder(cfg.anonKey)) {
          throw new Error("Supabase sin configurar: completa config/supabase.public.json.");
        }

        return window.supabase.createClient(cfg.url, cfg.anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
      })().catch((error) => {
        lastError = error;
        clientPromise = null; // permite reintentar
        throw error;
      });
    }

    return clientPromise;
  }

  async function isConfigured() {
    try {
      await getClient();
      return true;
    } catch (error) {
      return false;
    }
  }

  ChrisApp.supabaseClient = {
    getClient,
    isConfigured,
    getLastError() {
      return lastError;
    }
  };
})(window);
