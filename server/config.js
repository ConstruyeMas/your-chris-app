const fs = require("fs");
const path = require("path");
const ROOT_DIR = path.resolve(__dirname, "..");
const sharedConfig = require(path.join(ROOT_DIR, "config", "shared-config.js"));

// Orden de precedencia (gana el ultimo):
//   1. valores base de shared-config.js
//   2. archivos locales gitignored (dev): mercadopago.local.json,
//      supabase.local.json, supabase.public.json
//   3. variables de entorno (produccion / hosting)
//
// Asi en local trabajas con archivos y en el host permanente (Render/Railway)
// los secretos viven SOLO en variables de entorno, nunca en el repo.

function readJsonIfExists(relPath) {
  const filePath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(filePath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`No se pudo leer ${relPath}: ${error.message}`);
  }
}

function env(name) {
  const value = process.env[name];
  return value && String(value).trim() ? String(value).trim() : "";
}

function isPlaceholder(value) {
  return !value || /PEGA-AQUI|TU-PROYECTO|TU-ANON|xxxx/i.test(value);
}

function loadConfig() {
  const mpLocal = readJsonIfExists("config/mercadopago.local.json").mercadoPago || {};
  const sbPublic = readJsonIfExists("config/supabase.public.json");
  const sbLocal = readJsonIfExists("config/supabase.local.json");

  return {
    appName: sharedConfig.appName,
    supportEmail: sharedConfig.supportEmail,
    publicBaseUrl: env("PUBLIC_BASE_URL") || mpLocal.publicBaseUrl || "http://localhost:8787",

    mercadoPago: {
      mode: env("MP_MODE") || mpLocal.mode || "mock",
      accountReference: sharedConfig.mercadoPago.accountReference,
      publicBaseUrl: env("PUBLIC_BASE_URL") || mpLocal.publicBaseUrl || "http://localhost:8787",
      publicKey: env("MP_PUBLIC_KEY") || mpLocal.publicKey || "",
      accessToken: env("MP_ACCESS_TOKEN") || mpLocal.accessToken || "",
      notificationUrl: env("MP_NOTIFICATION_URL") || mpLocal.notificationUrl || "",
      statementDescriptor: mpLocal.statementDescriptor || sharedConfig.mercadoPago.statementDescriptor
    },

    supabase: {
      url: env("SUPABASE_URL") || sbPublic.url || "",
      anonKey: env("SUPABASE_ANON_KEY") || sbPublic.anonKey || "",
      serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY") || sbLocal.serviceRoleKey || ""
    },

    premiumPlan: {
      name: sharedConfig.premiumPlan.name,
      durationDays: Number(env("PREMIUM_DURATION_DAYS") || sharedConfig.premiumPlan.durationDays),
      monthlyPrice: Number(env("PREMIUM_MONTHLY_PRICE") || sharedConfig.premiumPlan.monthlyPrice),
      currency: env("PREMIUM_CURRENCY") || sharedConfig.premiumPlan.currency
    }
  };
}

function hasMercadoPagoCredentials(config) {
  return Boolean(
    config.mercadoPago.mode &&
    config.mercadoPago.mode !== "mock" &&
    config.mercadoPago.accessToken
  );
}

function hasSupabaseAdmin(config) {
  return Boolean(
    config.supabase.url &&
    config.supabase.serviceRoleKey &&
    !isPlaceholder(config.supabase.url) &&
    !isPlaceholder(config.supabase.serviceRoleKey)
  );
}

module.exports = {
  loadConfig,
  hasMercadoPagoCredentials,
  hasSupabaseAdmin
};
