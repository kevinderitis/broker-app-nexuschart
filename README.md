# NEXUSCHART

Plataforma interna de gestión de cuentas, simulación de posiciones y CRM. No es un broker y no ejecuta operaciones reales ni procesa pagos.

## Requisitos

- Node.js 22 o posterior
- npm 10 o posterior
- MongoDB en topología Replica Set (también un Replica Set de un solo nodo) o MongoDB Atlas

## Desarrollo

1. Copia `apps/api/.env.example` en `apps/api/.env` y define secretos aleatorios para `JWT_ACCESS_SECRET` y `INITIAL_MANAGER_SETUP_TOKEN`.
2. Configura `MONGODB_URI` apuntando a un Replica Set. El ledger usa transacciones MongoDB para actualizar saldo, movimiento y auditoría de forma atómica; una instancia standalone no sirve. Ejemplo local: `mongodb://127.0.0.1:27017/nexuschart?replicaSet=rs0`. No uses credenciales reales en archivos versionados.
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
- `GET /api/v1/customers/:id/notes` y `POST /api/v1/customers/:id/notes` — consultar/crear notas internas del CRM, solo manager
- `GET /api/v1/customers/:id/activity` — timeline auditado de actividad del cliente y su cuenta, solo manager
- `PATCH /api/v1/customers/:id/status` — activar/suspender/cerrar cliente y cuenta, solo manager
- `PATCH /api/v1/customers/:id/level` — asignar nivel, solo manager
- `PATCH /api/v1/customers/:id/limits` — definir límites individuales, solo manager
- `GET /api/v1/accounts/me` — consultar únicamente la cuenta propia, rol customer
- `POST /api/v1/accounts/:accountId/deposits` y `/withdrawals` — movimiento interno, solo manager; requieren `Idempotency-Key`
- `POST /api/v1/accounts/:accountId/transactions/:entryId/correction` — registrar compensación inmutable, solo manager; requiere `Idempotency-Key`
- `GET /api/v1/accounts/:accountId/transactions` y `GET /api/v1/transactions` — historial por cuenta y global, solo manager
- `GET /api/v1/transactions/me` — movimientos de la cuenta propia, rol customer

El token de acceso se mantiene en memoria en el frontend; no se persiste en localStorage. El refresh token solo se envía mediante cookie HttpOnly con `SameSite=Strict`. En producción, usar HTTPS y establecer `COOKIE_SECURE=true`, un origen explícito y secretos fuertes.

## Estado

El CRM y el portal son frontends independientes (`apps/crm` y `apps/portal`) y comparten API y base de datos. La fase 2 incorpora cuentas de cliente y niveles persistidos. La fase 3 incorpora saldo decimal, ledger append-only, historial de movimientos y correcciones compensatorias. Cada cambio de saldo y su evento de auditoría se confirman en la misma transacción MongoDB. Las acciones administrativas también escriben eventos append-only en `audit_events`.

Para dar de alta clientes, inicia sesión como manager, crea primero uno o más niveles desde “Niveles de cuenta” y luego usa “Clientes”. El cliente inicia sesión en el portal con la contraseña temporal definida durante el alta.
