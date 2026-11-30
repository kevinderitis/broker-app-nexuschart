# NEXUSCHART: roadmap de desarrollo

## Estado actual

- **Fase actual:** 12 — Acceso administrativo a cuentas (impersonación auditada), en implementación.
- **Siguiente fase:** 13 — QA y producción.
- **Avance por fases:** fases 0–9 implementadas y validadas por el usuario; fases 10–11 implementadas pendientes de revisión local; fase 12 en implementación; fase 13 pendiente.
- **Trabajo local incluido en el último cambio:** implementación de riesgo, ajustes de límites, corrección de errores reportados en movimientos y consulta de cuenta, y mejoras del portal/CRM. Este conjunto necesita revisión local y todavía no debe contarse como validado por el usuario.

Una fase se considera cerrada cuando su implementación y documentación están listas y el usuario confirma la revisión funcional. No se inicia la siguiente fase hasta cerrar la actual.

| Fase | Alcance | Prioridad | Estado |
|---:|---|---|---|
| 0 | Inspección y arquitectura | Fundamental | Completada |
| 1 | Autenticación y roles | Fundamental | Implementada |
| 2 | Usuarios, cuentas y niveles | Fundamental | Implementada |
| 3 | Ledger y balances internos | Fundamental | Implementada; revisión manual previa realizada, correcciones incluidas en el cambio actual |
| 4 | CRM de clientes | Fundamental | Implementada; revisión manual previa realizada |
| 5 | Leads y equipos | Alta | Implementada; revisión manual previa realizada |
| 6 | Gestión de posiciones | Fundamental | Implementada; revisión manual previa realizada |
| 7 | Risk Management y Margin Call | Alta | Completada y validada |
| 8 | Gráficos y datos CoinGecko | Alta | Completada y validada |
| 9 | Operations Dashboard | Alta | Completada y validada |
| 10 | Chat y comunicaciones | Media | Completada y validada |
| 11 | Promociones y notificaciones | Media | Implementada; pendiente de revisión local |
| 12 | Acceso administrativo a cuentas (impersonación auditada) | Alta | En implementación |
| 13 | QA y producción | Fundamental | Pendiente |

## Entregables por fase

### Fase 0 — Inspección y arquitectura

Inspección inicial y definición de arquitectura, estrategia MongoDB, evaluación de gráficos y proveedor de precios. Entregables: `docs/architecture.md` y este roadmap. Completada el 2026-11-29.

### Fase 1 — Autenticación y roles

API NestJS, CRM y portal de clientes como frontends separados, sesiones, roles `MANAGER`, `TEAM_LEADER`, `OPERATOR` y `CUSTOMER`, rutas protegidas y autorización en backend. Implementada. Para ejecutarla localmente se requieren MongoDB y secretos configurados.

### Fase 2 — Usuarios, cuentas y niveles

Perfiles persistentes, cuentas, estado y asignaciones, niveles configurables y límites heredados o individuales. El customer del CRM y el usuario del portal son la misma entidad; cada cliente se vincula a una cuenta. Implementada.

### Fase 3 — Ledger y balances internos

Movimientos internos e historial paginado. Ledger inmutable: las correcciones se registran con asientos compensatorios, sin borrar el registro original. Incluye idempotencia y proyección de saldo. Implementada. En el cambio actual se corrigió el índice único disperso para movimientos ordinarios y se habilitó consultar movimientos de cuentas cuyo estado no sea `ACTIVE`.

### Fase 4 — CRM de clientes

Clientes, filtros y búsqueda, perfil, saldo, asignación, límites, notas internas y actividad. Las notas pertenecen al mismo identificador de cliente que el usuario del portal, pero permanecen privadas del CRM. Implementada.

### Fase 5 — Leads y equipos

Lead y customer se modelan como una misma entidad. Incluye personal interno, equipos, asignación y reasignación, aislamiento de clientes por operador y visibilidad ampliada para team leader y administrador. Implementada.

### Fase 6 — Gestión de posiciones

Posiciones internas, apertura, edición, cierre, historial, precios de referencia, volumen, Stop Loss/Take Profit y P/L; no se envían órdenes a mercados. Implementada. Los precios se mantienen manuales hasta la integración de mercado de fase 8.

### Fase 7 — Risk Management y Margin Call

Límites de riesgo por nivel y cliente; cálculo de equity, margen usado/libre y nivel de margen; estados `Margin Warning`, `Margin Call` y `Critical Margin`; alertas persistidas ante transiciones y monitor backend periódico. La validación configurable exige `warning > call > critical`. No hay liquidación automática.

La implementación incluye endpoints de riesgo y vistas del CRM/portal. Se ajustó la actualización parcial de límites para conservar los valores existentes y validar umbrales solo cuando se modifican; también se corrigieron consultas de cuenta, ledger y riesgo para que el estado operativo de una cuenta no oculte su perfil o historial. **Validación pendiente:** volver a abrir el portal con el usuario customer y confirmar que carga perfil, cuenta, saldo, límites y movimientos; confirmar en CRM la edición de límites y la vista de riesgo.

### Fase 8 — Gráficos y datos de mercado CoinGecko

Adaptador backend de mercado, activos, datos OHLC, temporalidades disponibles, gráficos, caché y límites de consulta. No se mostrarán precios inventados; se indicarán proveedor y granularidad reales. Antes de comercializar, confirmar plan y derechos de CoinGecko.

### Fase 9 — Operations Dashboard

Vistas globales y particulares según permisos para clientes, operaciones, transacciones, posiciones, margin calls, actividad y comunicaciones. Métricas derivadas solo de datos persistidos.

### Fase 10 — Chat y comunicaciones

Bandeja de soporte y conversaciones cliente/CRM, asignación, historial, estados y comentarios internos.

### Fase 11 — Promociones y notificaciones

Campañas, segmentación por nivel/cliente, límites de frecuencia, dismissals y centro de notificaciones.

### Fase 12 — Acceso administrativo a cuentas

Impersonación temporal sin conocer la contraseña del cliente. Registrar administrador, cliente, motivo, inicio/fin, duración y acciones; revocar sesiones; la sesión permite todo lo que el cliente puede hacer (no es solo lectura). La sesión siempre identifica al administrador.

Implementado:

- `ImpersonationSession` (`impersonation_sessions`): administrador, cliente, motivo, `startedAt`, `expiresAt`, `endedAt`, `endReason`, `readOnly:false`, `adminTokenVersion`, `customerTokenVersion`, código de handoff de un solo uso (`handoffHash`/`handoffExpiresAt`/`handoffUsedAt`), `actionCount`, `lastActionAt`, IP/User-Agent opcionales.
- `POST /api/v1/impersonation/sessions` (MANAGER): crea sesión con motivo obligatorio y duración acotada (`IMPERSONATION_TTL_MINUTES`, `IMPERSONATION_MAX_TTL_MINUTES`); no requiere ni expone la contraseña del cliente; devuelve `handoffCode` de vida corta y `portalUrl`. Revoca sesiones activas previas del mismo admin+cliente.
- `GET /api/v1/impersonation/sessions` (`?status=active|ended|all`), `GET /api/v1/impersonation/sessions/:id`, `POST /api/v1/impersonation/sessions/:id/end` (MANAGER, revocar).
- `POST /api/v1/auth/impersonation/exchange`: intercambio público de `handoffCode` (un solo uso) por token de acceso temporal. No crea sesión de refresh.
- `GET /api/v1/auth/impersonation/context` y `POST /api/v1/auth/impersonation/end` (token de impersonación).
- Token JWT con `sub`/`role` del cliente + claims `imp: { sessionId, adminId, adminRole, adminVer }`; TTL acotado a la sesión. `JwtAuthGuard` revalida sesión activa y administrador activo en cada request.
- **Mismos permisos que el cliente:** la sesión mantiene `role=CUSTOMER`; puede hacer todo lo que ese cliente puede hacer. No permite operaciones que el cliente no puede, ni acciones administrativas; `POST /auth/impersonation/end` permite cerrar la propia sesión. No es solo lectura.
- **Auditoría:** la acción se atribuye siempre al administrador; se registra `impersonationSessionId`, `impersonatedCustomerId`, `impersonation`, `impersonatedRole`. Eventos `impersonation.start`, `impersonation.exchange`, `impersonation.access`, `impersonation.end`. `AuditService.impersonationSummary` / `listImpersonationActions`.
- **CRM:** botón "Acceder como cliente" en el perfil (solo MANAGER, cliente activo) con modal de motivo + duración; abre el portal en pestaña nueva; sección "Accesos" con sesiones, estado, acciones, duración y "Revocar".
- **Portal:** entrada `?impersonation=<handoffCode>`, recepción de token, sesión temporal, banner con administrador/motivo/vencimiento y "Salir"; no usa refresh normal ni contraseña del cliente; chat habilitado como para el cliente.

### Fase 13 — QA y producción

Revisión integral de seguridad, índices, accesibilidad, rendimiento y responsividad; verificación de flujos, builds, Docker, despliegue y documentación operativa/API.

## Reglas transversales

- CRM y portal son aplicaciones separadas que usan el mismo backend modular y la misma base MongoDB.
- Los permisos y el ámbito de asignación se comprueban en el backend, no solo en la interfaz.
- No introducir datos ficticios de clientes, saldos, operaciones o mercado en entornos de producto.
- Toda acción financiera y administrativa relevante deja auditoría. El ledger no se edita ni elimina.
- No implementar trading real, brokers, pagos, pasarelas ni blockchain.
- Cerrar y documentar cada fase antes de comenzar la siguiente; solicitar al usuario revisión local antes de dar una fase por validada.
