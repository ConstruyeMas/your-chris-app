(function (window) {
  const ChrisApp = window.ChrisApp || (window.ChrisApp = {});
  const config = ChrisApp.config;
  const storage = ChrisApp.storage;

  function nowIso() {
    return new Date().toISOString();
  }

  // El estado premium ahora pertenece a un USUARIO (auth) y se lee desde la
  // tabla subscriptions de Supabase. RLS deja al cliente LEER su fila pero no
  // escribirla: el cache en localStorage es solo para pintar rapido, NUNCA la
  // fuente de verdad. En cada arranque se refresca desde el servidor.
  function normalizePremiumState(raw) {
    const source = raw || {};
    const expirationDate = source.expirationDate || "";
    let status = source.status || "inactive";

    if (status === "active" && expirationDate) {
      const isExpired = new Date(expirationDate).getTime() < Date.now();
      if (isExpired) {
        status = "expired";
      }
    }

    return {
      status,
      activationDate: source.activationDate || "",
      expirationDate,
      paymentReference: source.paymentReference || "",
      lastIntentId: source.lastIntentId || "",
      paymentStatus: source.paymentStatus || "idle",
      mode: source.mode || "supabase",
      userId: source.userId || "",
      installationId: source.installationId || storage.getInstallationId(),
      apiAvailable: source.apiAvailable === true,
      updatedAt: source.updatedAt || nowIso(),
      planName: source.planName || config.premiumPlan.name,
      monthlyPriceLabel: source.monthlyPriceLabel || config.premiumPlan.monthlyPriceLabel,
      cycleLabel: source.cycleLabel || config.premiumPlan.cycleLabel
    };
  }

  function statusMeta(status) {
    const map = {
      active: { label: "Activa", tone: "active" },
      pending: { label: "Pendiente", tone: "pending" },
      expired: { label: "Vencida", tone: "expired" },
      inactive: { label: "Normal", tone: "inactive" }
    };
    return map[status] || map.inactive;
  }

  function mapSubscriptionRow(row) {
    if (!row) {
      return {
        status: "inactive",
        expirationDate: "",
        paymentReference: "",
        paymentStatus: "idle",
        updatedAt: nowIso()
      };
    }

    return {
      status: row.status || "inactive",
      expirationDate: row.current_period_end || "",
      paymentReference: row.payment_reference || "",
      paymentStatus: row.status === "active"
        ? "approved"
        : (row.status === "pending" ? "pending" : "idle"),
      updatedAt: row.updated_at || nowIso()
    };
  }

  function createPremiumManager(options) {
    const state = options.state;

    function syncPremium(nextState) {
      state.premium = normalizePremiumState({
        ...state.premium,
        ...nextState
      });
      // Cache solo para UI; no es autoritativo.
      storage.writePremiumState(state.premium);

      if (typeof options.onChange === "function") {
        options.onChange(state.premium);
      }

      return state.premium;
    }

    // Lee la suscripcion real del usuario desde Supabase.
    async function refresh() {
      let user = null;
      try {
        user = await ChrisApp.auth.getUser();
      } catch (error) {
        user = null;
      }

      if (!user) {
        return syncPremium({
          status: "inactive",
          activationDate: "",
          expirationDate: "",
          paymentReference: "",
          paymentStatus: "idle",
          userId: "",
          apiAvailable: false,
          updatedAt: nowIso()
        });
      }

      try {
        const sb = await ChrisApp.supabaseClient.getClient();
        const { data, error } = await sb
          .from("subscriptions")
          .select("status, current_period_end, payment_reference, updated_at")
          .eq("user_id", user.id)
          .maybeSingle();

        if (error) {
          throw error;
        }

        return syncPremium({
          ...mapSubscriptionRow(data),
          userId: user.id,
          apiAvailable: true
        });
      } catch (error) {
        // Si no se puede verificar, NO regalamos premium: degradamos a inactive.
        console.warn("No se pudo leer la suscripcion:", error.message || error);
        return syncPremium({
          status: "inactive",
          userId: user.id,
          apiAvailable: false,
          updatedAt: nowIso()
        });
      }
    }

    async function bootstrap() {
      // Pinta rapido con cache, luego refresca de servidor (autoritativo).
      syncPremium(storage.readPremiumState() || {});
      await refresh();
    }

    // Fase 3 (Mercado Pago): al volver de un checkout, basta refrescar el
    // estado real desde el servidor.
    async function validateReturnFlow() {
      return refresh();
    }

    // Inicia la suscripcion recurrente: pide al servidor crear el preapproval
    // de Mercado Pago y redirige al checkout. El usuario autoriza una vez.
    async function startCheckout() {
      const token = await ChrisApp.auth.getAccessToken();
      if (!token) {
        throw new Error("Inicia sesion para activar premium.");
      }
      const res = await window.fetch(config.apiBase + "/subscription/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + token
        }
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "No se pudo iniciar la suscripcion.");
      }
      const data = await res.json();
      if (!data.initPoint) {
        throw new Error("Mercado Pago no devolvio el checkout.");
      }
      window.location.href = data.initPoint;
    }

    // Enforcement del lado servidor (cierra H1): pregunta al servidor si la
    // suscripcion esta vigente. Editar localStorage no cambia esta respuesta.
    async function verifyActiveOnServer() {
      try {
        const token = await ChrisApp.auth.getAccessToken();
        if (!token) {
          return false;
        }
        const res = await window.fetch(config.apiBase + "/premium/check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
          }
        });
        if (!res.ok) {
          return false;
        }
        const data = await res.json();
        if (data.configured) {
          // Sincroniza el estado local con la verdad del servidor.
          syncPremium({
            status: data.active ? "active" : (data.status || "inactive"),
            expirationDate: data.currentPeriodEnd || "",
            apiAvailable: true
          });
        }
        return data.active === true;
      } catch (error) {
        return false;
      }
    }

    function canUsePremium() {
      return state.premium.status === "active";
    }

    function getStatusMeta() {
      return statusMeta(state.premium.status);
    }

    return {
      bootstrap,
      refresh,
      canUsePremium,
      verifyActiveOnServer,
      getStatusMeta,
      normalizePremiumState,
      startCheckout,
      syncPremium,
      validateReturnFlow
    };
  }

  ChrisApp.premium = {
    createManager: createPremiumManager,
    normalizePremiumState,
    statusMeta
  };
})(window);
