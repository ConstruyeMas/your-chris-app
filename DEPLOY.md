# Despliegue — Your CHRIS App

El servidor Node (`server/server.js`) sirve **el frontend Y la API en el mismo
origen**. Esto resuelve H2: en produccion ya existe backend real, y el frontend
habla con `./api/...` sin CORS ni hosting separado. GitHub Pages deja de ser
necesario (la app vivira en el host del servidor).

## Variables de entorno

| Variable | Para que sirve | Secreto |
|---|---|---|
| `PORT` | Puerto (lo asigna el host). Default 8787. | no |
| `PUBLIC_BASE_URL` | URL publica del sitio (para back_urls de Mercado Pago). | no |
| `SUPABASE_URL` | Proyecto Supabase. | no |
| `SUPABASE_ANON_KEY` | Llave publica del frontend. | no |
| `SUPABASE_SERVICE_ROLE_KEY` | Llave del servidor: unica que puede escribir premium. | **SI** |
| `MP_MODE` | `mock` (default) o `mercadopago-prod` (Fase 3). | no |
| `MP_ACCESS_TOKEN` | Token de Mercado Pago (Fase 3). | **SI** |
| `MP_PUBLIC_KEY` | Llave publica de Mercado Pago (Fase 3). | no |
| `MP_NOTIFICATION_URL` | URL del webhook de Mercado Pago (Fase 3). | no |

En local NO necesitas variables de entorno: se usan los archivos gitignored
`config/supabase.local.json` y `config/mercadopago.local.json`. En el host,
las variables de entorno ganan sobre los archivos.

## Render (recomendado)

1. Sube la rama a GitHub.
2. En Render: *New > Web Service*, conecta el repo. `render.yaml` ya define
   build (`npm install`) y start (`npm start`).
3. Carga las variables de entorno del cuadro de arriba (las marcadas `sync:false`).
4. Deploy. La URL queda como `https://<servicio>.onrender.com`.
5. Pon esa URL en `PUBLIC_BASE_URL`.

## Verificacion post-deploy

- `GET /api/health` -> `{ "ok": true }`
- `GET /api/public-config` -> devuelve `supabaseUrl` y `supabaseAnonKey`
- Abrir la URL: debe cargar el gate de login (Supabase configurado).
