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

La configuración inicial solo funciona si no existe ningún usuario. Después de crear el administrador, elimina `INITIAL_MANAGER_SETUP_TOKEN` del entorno. El administrador inicial puede invitar a miembros internos desde `POST /api/v1/auth/users`.

## API inicial

- `GET /api/v1/health`
- `POST /api/v1/auth/bootstrap` — inicialización única del primer manager
- `POST /api/v1/auth/login` — access JWT y refresh cookie HttpOnly
- `POST /api/v1/auth/refresh` — rotación del refresh token
- `POST /api/v1/auth/logout` — revocación del refresh token
- `GET /api/v1/auth/me` — perfil autenticado
- `POST /api/v1/auth/users` — invitación interna, solo manager
- `GET /api/v1/account-levels` — listar niveles, solo manager
- `POST /api/v1/account-levels` — crear nivel, solo manager
- `PATCH /api/v1/account-levels/:id` y `DELETE /api/v1/account-levels/:id` — editar/eliminar nivel, solo manager
- `GET /api/v1/customers` — buscar y listar clientes, solo manager
- `POST /api/v1/customers` — crear cliente con cuenta y nivel, solo manager
- `GET /api/v1/customers/:id` — ver perfil con cuenta, solo manager
- `PATCH /api/v1/customers/:id/status` — activar/suspender/cerrar cliente y cuenta, solo manager
- `PATCH /api/v1/customers/:id/level` — asignar nivel, solo manager
- `PATCH /api/v1/customers/:id/limits` — definir límites individuales, solo manager
- `GET /api/v1/accounts/me` — consultar únicamente la cuenta propia, rol customer

El token de acceso se mantiene en memoria en el frontend; no se persiste en localStorage. El refresh token solo se envía mediante cookie HttpOnly con `SameSite=Strict`. En producción, usar HTTPS y establecer `COOKIE_SECURE=true`, un origen explícito y secretos fuertes.

## Estado

El CRM y el portal son frontends independientes (`apps/crm` y `apps/portal`) y comparten API y base de datos. La fase 2 incorpora cuentas de cliente y niveles persistidos; balances y movimientos se incorporarán con el ledger. Las acciones administrativas de usuarios, cuentas y niveles escriben eventos append-only en `audit_events`.

Para dar de alta clientes, inicia sesión como manager, crea primero uno o más niveles desde “Niveles de cuenta” y luego usa “Clientes”. El cliente inicia sesión en el portal con la contraseña temporal definida durante el alta.
