// ============================================================================
// Smoke-test de Supabase (Fase 1) — verificacion REAL, no "deberia funcionar".
//
// Corre:  npm run check:supabase
//
// Comprueba, contra tu proyecto Supabase real:
//   1. Que la config publica (url + anonKey) y el secreto (serviceRoleKey)
//      esten presentes.
//   2. Que el backend (service_role) SI puede leer las tablas del esquema.
//   3. Que un cliente anonimo NO puede escribir el estado premium
//      (RLS bloquea el insert/update en subscriptions). <-- nucleo de H1.
//
// No imprime ninguna llave secreta.
// ============================================================================
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(__dirname, "..");

function readJson(relPath, required) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    if (required) {
      throw new Error(`Falta ${relPath}. Crealo a partir del .example.`);
    }
    return null;
  }
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

function looksLikePlaceholder(value) {
  return !value || /PEGA-AQUI|TU-PROYECTO|TU-ANON|xxxx/i.test(value);
}

async function main() {
  const pub = readJson("config/supabase.public.json", true);
  const local = readJson("config/supabase.local.json", true);

  if (looksLikePlaceholder(pub.url) || looksLikePlaceholder(pub.anonKey)) {
    throw new Error("config/supabase.public.json todavia tiene placeholders (url/anonKey).");
  }
  if (looksLikePlaceholder(local.serviceRoleKey)) {
    throw new Error("config/supabase.local.json todavia tiene placeholder (serviceRoleKey).");
  }

  const admin = createClient(pub.url, local.serviceRoleKey, {
    auth: { persistSession: false }
  });
  const anon = createClient(pub.url, pub.anonKey, {
    auth: { persistSession: false }
  });

  let pass = 0;
  let fail = 0;
  const ok = (msg) => { pass++; console.log("  PASS  " + msg); };
  const no = (msg) => { fail++; console.log("  FAIL  " + msg); };

  console.log("\nYour CHRIS App — smoke-test Supabase\n");

  // 2. El backend (service_role) ve las tablas del esquema.
  for (const table of ["profiles", "subscriptions"]) {
    const { error } = await admin.from(table).select("*").limit(1);
    if (error) {
      no(`service_role no pudo leer '${table}': ${error.message} (¿corriste supabase/schema.sql?)`);
    } else {
      ok(`service_role lee la tabla '${table}' (esquema aplicado)`);
    }
  }

  // 3. NUCLEO H1: un cliente anonimo NO puede escribir premium.
  const fakeUser = "00000000-0000-0000-0000-000000000001";
  const { error: insErr } = await anon
    .from("subscriptions")
    .insert({ user_id: fakeUser, status: "active" });
  if (insErr) {
    ok(`anon NO puede insertar premium (RLS bloquea): ${insErr.code || insErr.message}`);
  } else {
    no("anon SI pudo insertar en subscriptions — RLS mal configurada (riesgo H1). Revisa policies.");
    // limpieza best-effort con admin
    await admin.from("subscriptions").delete().eq("user_id", fakeUser);
  }

  const { error: updErr } = await anon
    .from("subscriptions")
    .update({ status: "active" })
    .eq("user_id", fakeUser);
  if (updErr) {
    ok(`anon NO puede actualizar premium (RLS bloquea): ${updErr.code || updErr.message}`);
  } else {
    no("anon SI pudo actualizar subscriptions — RLS mal configurada (riesgo H1).");
  }

  console.log(`\nResultado: ${pass} PASS, ${fail} FAIL\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nERROR:", err.message, "\n");
  process.exit(1);
});
