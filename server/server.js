const http = require("http");
const fs = require("fs");
const path = require("path");
const { loadConfig, hasSupabaseAdmin } = require("./config");
const {
  completeMockPayment,
  createPaymentIntent,
  getPremiumPayload,
  getValidationPayload,
  handleWebhook
} = require("./payment-service");
const {
  getUserFromToken,
  getSubscription,
  isCurrentlyActive
} = require("./supabase-admin");

const PORT = Number(process.env.PORT || 8787);
// Anchor the project root to this file's location, not the launch directory,
// so the server serves the right files regardless of where it is started from.
const ROOT_DIR = path.resolve(__dirname, "..");
const config = loadConfig();
config.mercadoPago.checkoutMockPath = "/mock-mercadopago-checkout.html";
config.mercadoPago.publicBaseUrl = config.mercadoPago.publicBaseUrl || `http://localhost:${PORT}`;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp"
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload, null, 2));
}

function sendError(response, statusCode, message) {
  sendJson(response, statusCode, {
    error: message
  });
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk.toString("utf8");
    });

    request.on("end", () => {
      resolve(body ? JSON.parse(body) : {});
    });

    request.on("error", reject);
  });
}

function serveStaticFile(response, filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[extension] || "application/octet-stream";

  fs.readFile(filePath, (error, fileBuffer) => {
    if (error) {
      sendError(response, 404, "Archivo no encontrado.");
      return;
    }

    response.writeHead(200, {
      "Content-Type": contentType
    });
    response.end(fileBuffer);
  });
}

function safeFilePath(urlPathname) {
  const normalizedPath = path.normalize(path.join(ROOT_DIR, urlPathname));

  if (!normalizedPath.startsWith(ROOT_DIR)) {
    return null;
  }

  return normalizedPath;
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, `http://localhost:${PORT}`);

  try {
    if (request.method === "GET" && requestUrl.pathname === "/api/health") {
      sendJson(response, 200, { ok: true });
      return;
    }

    // Config publica para el frontend (url + anon de Supabase). Permite que
    // el hosting inyecte estos valores por variables de entorno sin commitearlos.
    if (request.method === "GET" && requestUrl.pathname === "/api/public-config") {
      sendJson(response, 200, {
        supabaseUrl: config.supabase.url || "",
        supabaseAnonKey: config.supabase.anonKey || ""
      });
      return;
    }

    // Verificacion de premium del lado servidor (cierra H1):
    // el cliente manda su access token; el servidor lo valida con Supabase y
    // lee la suscripcion con service_role. La respuesta NO es falsificable
    // editando localStorage.
    if (request.method === "POST" && requestUrl.pathname === "/api/premium/check") {
      if (!hasSupabaseAdmin(config)) {
        sendJson(response, 200, { active: false, configured: false });
        return;
      }
      const authHeader = request.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const user = await getUserFromToken(config, token);
      if (!user) {
        sendError(response, 401, "Sesion invalida.");
        return;
      }
      const subscription = await getSubscription(config, user.id);
      sendJson(response, 200, {
        configured: true,
        active: isCurrentlyActive(subscription),
        status: subscription ? subscription.status : "inactive",
        currentPeriodEnd: subscription ? subscription.current_period_end : null
      });
      return;
    }

    if (request.method === "GET" && requestUrl.pathname === "/api/premium/status") {
      const installationId = requestUrl.searchParams.get("installationId");

      if (!installationId) {
        sendError(response, 400, "installationId es obligatorio.");
        return;
      }

      sendJson(response, 200, getPremiumPayload(installationId, config));
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/payments/create-intent") {
      const body = await readRequestBody(request);
      const installationId = body.installationId;

      if (!installationId) {
        sendError(response, 400, "installationId es obligatorio.");
        return;
      }

      const payload = await createPaymentIntent(installationId, body.customerSnapshot || {}, config);
      sendJson(response, 200, payload);
      return;
    }

    if (request.method === "GET" && requestUrl.pathname === "/api/payments/validate") {
      const installationId = requestUrl.searchParams.get("installationId");
      const intentId = requestUrl.searchParams.get("intentId");

      if (!installationId || !intentId) {
        sendError(response, 400, "installationId e intentId son obligatorios.");
        return;
      }

      sendJson(response, 200, getValidationPayload(intentId, installationId, config));
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/payments/mock-complete") {
      const body = await readRequestBody(request);
      const payload = completeMockPayment(
        body.intentId,
        body.installationId,
        body.status,
        config
      );
      sendJson(response, 200, payload);
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/payments/webhook") {
      const body = await readRequestBody(request);
      const payload = await handleWebhook(body, config);
      sendJson(response, 200, payload);
      return;
    }

    const rawPathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
    let pathname;
    try {
      pathname = decodeURIComponent(rawPathname);
    } catch (decodeError) {
      sendError(response, 400, "Ruta invalida.");
      return;
    }
    const filePath = safeFilePath(pathname.replace(/^\//, ""));

    if (!filePath) {
      sendError(response, 403, "Ruta no permitida.");
      return;
    }

    serveStaticFile(response, filePath);
  } catch (error) {
    console.error(error);
    sendError(response, 500, error.message || "Error interno del servidor.");
  }
});

server.listen(PORT, () => {
  console.log(`Your CHRIS App disponible en http://localhost:${PORT}`);
});
