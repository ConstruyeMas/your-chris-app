const { createClient } = require("@supabase/supabase-js");
const { hasSupabaseAdmin } = require("./config");

// Cliente Supabase con service_role: salta RLS y es el UNICO que puede
// escribir el estado premium (subscriptions). Vive solo en el servidor;
// la service_role key nunca llega al navegador.
let cachedClient = null;
let cachedKey = "";

function getAdminClient(config) {
  if (!hasSupabaseAdmin(config)) {
    throw new Error("Supabase admin sin configurar (falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  }

  const signature = config.supabase.url + "::" + config.supabase.serviceRoleKey;
  if (!cachedClient || cachedKey !== signature) {
    cachedClient = createClient(config.supabase.url, config.supabase.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    cachedKey = signature;
  }
  return cachedClient;
}

// Verifica un access token (JWT de Supabase Auth) y devuelve el usuario.
// Es como el servidor confia en "quien eres" sin creerle al cliente.
async function getUserFromToken(config, accessToken) {
  if (!accessToken) {
    return null;
  }
  const admin = getAdminClient(config);
  const { data, error } = await admin.auth.getUser(accessToken);
  if (error || !data || !data.user) {
    return null;
  }
  return data.user;
}

// Lee la suscripcion de un usuario (fuente de verdad del premium).
async function getSubscription(config, userId) {
  const admin = getAdminClient(config);
  const { data, error } = await admin
    .from("subscriptions")
    .select("user_id, status, mp_preapproval_id, mp_payer_id, current_period_end, last_payment_id, payment_reference, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error("No se pudo leer la suscripcion: " + error.message);
  }
  return data || null;
}

// Escribe (upsert) el estado de la suscripcion. Solo el servidor llega aqui.
async function upsertSubscription(config, userId, fields) {
  const admin = getAdminClient(config);
  const row = {
    user_id: userId,
    updated_at: new Date().toISOString(),
    ...fields
  };
  const { data, error } = await admin
    .from("subscriptions")
    .upsert(row, { onConflict: "user_id" })
    .select()
    .maybeSingle();
  if (error) {
    throw new Error("No se pudo actualizar la suscripcion: " + error.message);
  }
  return data;
}

// Calcula si una suscripcion esta vigente AHORA (y sincroniza expiracion).
function isCurrentlyActive(subscription) {
  if (!subscription || subscription.status !== "active") {
    return false;
  }
  if (subscription.current_period_end) {
    return new Date(subscription.current_period_end).getTime() > Date.now();
  }
  return true;
}

module.exports = {
  getAdminClient,
  getUserFromToken,
  getSubscription,
  upsertSubscription,
  isCurrentlyActive
};
