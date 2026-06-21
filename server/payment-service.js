// ============================================================================
// Mercado Pago — SUSCRIPCION RECURRENTE (preapproval) + persistencia en Supabase
//
// Fase 3:
//   - El usuario autoriza UNA vez (preapproval); MP cobra solo cada mes.
//   - El webhook actualiza el estado real de la suscripcion en Supabase
//     (service_role). El cliente nunca escribe premium.
//   - Impago / cancelacion => degrada la cuenta a 'inactive'.
//
// Verificacion real pendiente: requiere credenciales MP y URL publica.
// ============================================================================
const { hasMercadoPagoCredentials } = require("./config");
const { upsertSubscription, getSubscription } = require("./supabase-admin");

const MP_API = "https://api.mercadopago.com";

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function mpFetch(config, urlPath, options) {
  const response = await fetch(MP_API + urlPath, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.mercadoPago.accessToken}`,
      "Content-Type": "application/json",
      ...(options && options.headers ? options.headers : {})
    }
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (error) {
    body = { raw: text };
  }
  if (!response.ok) {
    const message = body && body.message ? body.message : ("HTTP " + response.status);
    throw new Error("Mercado Pago: " + message);
  }
  return body;
}

// Crea la suscripcion recurrente y deja la cuenta en 'pending' hasta que MP
// confirme la autorizacion via webhook.
async function createPreapproval(config, user) {
  if (!hasMercadoPagoCredentials(config)) {
    throw new Error("Mercado Pago sin configurar (falta MP_ACCESS_TOKEN / MP_MODE).");
  }

  const plan = config.premiumPlan;
  const backUrl = `${config.mercadoPago.publicBaseUrl}/App_Recibo_Themes.html`;

  const preapproval = await mpFetch(config, "/preapproval", {
    method: "POST",
    body: JSON.stringify({
      reason: plan.name,
      external_reference: user.id,
      payer_email: user.email,
      back_url: backUrl,
      status: "pending",
      auto_recurring: {
        frequency: 1,
        frequency_type: "months",
        transaction_amount: Number(plan.monthlyPrice),
        currency_id: plan.currency
      }
    })
  });

  await upsertSubscription(config, user.id, {
    status: "pending",
    mp_preapproval_id: preapproval.id || "",
    mp_payer_id: preapproval.payer_id ? String(preapproval.payer_id) : "",
    payment_reference: preapproval.id || ""
  });

  return {
    preapprovalId: preapproval.id || "",
    initPoint: preapproval.init_point || preapproval.sandbox_init_point || ""
  };
}

// Mapea el estado de un preapproval de MP al estado de nuestra suscripcion.
function mapPreapprovalStatus(mpStatus) {
  switch (mpStatus) {
    case "authorized":
      return "active";
    case "pending":
      return "pending";
    case "paused":
    case "cancelled":
      return "inactive";
    default:
      return "inactive";
  }
}

// Procesa una notificacion de MP. Devuelve un resumen para el log.
async function handleWebhook(config, payload, query) {
  if (!hasMercadoPagoCredentials(config)) {
    return { ok: true, mode: "mock", processed: false };
  }

  // MP manda el tipo/topic y el id por body o por querystring.
  const type = (payload && (payload.type || payload.topic)) || (query && (query.type || query.topic)) || "";
  const dataId =
    (payload && payload.data && payload.data.id) ||
    (payload && payload.id) ||
    (query && query.id) ||
    "";

  if (!dataId) {
    return { ok: true, processed: false, reason: "sin id" };
  }

  // Suscripcion (preapproval): autorizada / pausada / cancelada.
  if (/preapproval/i.test(type)) {
    const pre = await mpFetch(config, "/preapproval/" + encodeURIComponent(dataId), { method: "GET" });
    const userId = pre.external_reference;
    if (!userId) {
      return { ok: true, processed: false, reason: "preapproval sin external_reference" };
    }

    const status = mapPreapprovalStatus(pre.status);
    const fields = {
      status,
      mp_preapproval_id: pre.id || dataId,
      mp_payer_id: pre.payer_id ? String(pre.payer_id) : "",
      payment_reference: pre.id || dataId
    };
    if (status === "active") {
      fields.current_period_end = addDays(new Date(), config.premiumPlan.durationDays);
    }
    await upsertSubscription(config, userId, fields);
    return { ok: true, processed: true, kind: "preapproval", status };
  }

  // Pago recurrente autorizado: extiende el periodo pagado.
  if (/payment/i.test(type)) {
    const payment = await mpFetch(config, "/v1/payments/" + encodeURIComponent(dataId), { method: "GET" });
    const userId = payment.external_reference || (payment.metadata && payment.metadata.user_id);
    if (!userId) {
      return { ok: true, processed: false, reason: "payment sin external_reference" };
    }
    if (payment.status === "approved") {
      await upsertSubscription(config, userId, {
        status: "active",
        last_payment_id: String(payment.id || dataId),
        current_period_end: addDays(new Date(), config.premiumPlan.durationDays)
      });
      return { ok: true, processed: true, kind: "payment", status: "active" };
    }
    // Pago rechazado/cancelado: degrada (impago).
    if (payment.status === "rejected" || payment.status === "cancelled") {
      const sub = await getSubscription(config, userId);
      // Solo degrada si el periodo ya vencio; si sigue vigente, respeta lo pagado.
      const stillValid = sub && sub.current_period_end && new Date(sub.current_period_end).getTime() > Date.now();
      if (!stillValid) {
        await upsertSubscription(config, userId, { status: "inactive" });
      }
      return { ok: true, processed: true, kind: "payment", status: payment.status };
    }
    return { ok: true, processed: true, kind: "payment", status: payment.status || "pending" };
  }

  return { ok: true, processed: false, reason: "tipo no manejado: " + type };
}

// SOLO para desarrollo local en modo mock: activa premium sin pago real,
// escribiendo en Supabase. Cerrado en produccion (cierra H4).
async function mockActivate(config, user) {
  if (config.mercadoPago.mode !== "mock") {
    throw new Error("La activacion de prueba esta deshabilitada fuera de modo mock.");
  }
  await upsertSubscription(config, user.id, {
    status: "active",
    payment_reference: "MOCK-" + Date.now(),
    current_period_end: addDays(new Date(), config.premiumPlan.durationDays)
  });
  return { ok: true, status: "active", mode: "mock" };
}

module.exports = {
  createPreapproval,
  handleWebhook,
  mockActivate
};
