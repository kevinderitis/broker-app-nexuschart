# NEXUSCHART

Plataforma interna de gestión de cuentas, simulación de posiciones y CRM. No es un broker y no ejecuta operaciones reales ni procesa pagos.

## Requisitos

- Node.js 22 o posterior
- npm 10 o posterior
- MongoDB local o una URI de MongoDB

## Desarrollo

1. Copia `apps/api/.env.example` en `apps/api/.env` y define secretos aleatorios para `JWT_ACCESS_SECRET` y `INITIAL_MANAGER_SETUP_TOKEN`.
2. Configura `MONGODB_URI`. No uses credenciales reales en archivos versionados.
3. Instala dependencias con `npm install`.
4. Ejecuta `npm run dev`.
5. Abre el CRM en `http://localhost:5173/setup` y crea el primer administrador con el token inicial.
6. Inicia sesión en `http://localhost:5173/login`. El portal de clientes corre en `http://localhost:5174`.

La configuración inicial solo funciona si no existe ningún usuario. Después de crear el administrador, elimina `INITIAL_MANAGER_SETUP_TOKEN` del entorno. El administrador inicial puede invitar a miembros internos desde `POST /api/v1/auth/users`; la creación y gestión ampliada de clientes corresponde a la fase 2.

## API inicial

- `GET /api/v1/health`
- `POST /api/v1/auth/bootstrap` — inicialización única del primer manager
- `POST /api/v1/auth/login` — access JWT y refresh cookie HttpOnly
- `POST /api/v1/auth/refresh` — rotación del refresh token
- `POST /api/v1/auth/logout` — revocación del refresh token
- `GET /api/v1/auth/me` — perfil autenticado
- `POST /api/v1/auth/users` — invitación interna, solo manager

El token de acceso se mantiene en memoria en el frontend; no se persiste en localStorage. El refresh token solo se envía mediante cookie HttpOnly con `SameSite=Strict`. En producción, usar HTTPS y establecer `COOKIE_SECURE=true`, un origen explícito y secretos fuertes.

## Estado

La fase 1 implementa el esqueleto funcional de autenticación y roles. El CRM y el portal son frontends independientes (`apps/crm` y `apps/portal`) y comparten API y base de datos. Los módulos operativos de clientes, cuentas, ledger y posiciones se habilitarán en las fases siguientes.
