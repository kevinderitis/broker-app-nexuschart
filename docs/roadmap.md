# NEXUSCHART: roadmap de desarrollo

Cada fase se implementa, verifica, documenta y confirma por separado. Al cerrar una fase se detiene el trabajo hasta recibir la siguiente asignación.

| Fase | Alcance | Prioridad |
|---:|---|---|
| 0 | Inspección y arquitectura | Fundamental |
| 1 | Autenticación y roles | Fundamental |
| 2 | Usuarios, cuentas y niveles | Fundamental |
| 3 | Ledger y balances internos | Fundamental |
| 4 | CRM de clientes | Fundamental |
| 5 | Leads y equipos | Alta |
| 6 | Gestión de posiciones | Fundamental |
| 7 | Risk Management y Margin Call | Alta |
| 8 | Gráficos CoinGecko | Alta |
| 9 | Operations Dashboard | Alta |
| 10 | Chat y comunicaciones | Media |
| 11 | Promociones y notificaciones | Media |
| 12 | Acceso administrativo a cuentas (impersonación auditada) | Alta |
| 13 | QA y producción | Fundamental |

## Entregables y condiciones por fase

### Fase 0 — Inspección y arquitectura

Inspección de código, dependencias e historial; definición de arquitectura, estrategia MongoDB, evaluación de gráficos y CoinGecko. Entregables: `docs/architecture.md` y este roadmap. Completada el 2026-11-29; el repositorio no tenía código ni historial previo.

### Fase 1 — Autenticación y roles

Fundación React/Vite para CRM y portal como frontends separados, API NestJS, configuración MongoDB y entornos, comunicación frontend/API, sesiones seguras, `MANAGER`/`TEAM_LEADER`/`OPERATOR` y `CUSTOMER`, permisos backend, rutas protegidas y navegación inicial. Implementada; requiere configurar MongoDB y secretos para ejecutarse localmente.

### Fase 2 — Usuarios, cuentas y niveles

Perfiles y cuentas persistentes, estado y asignación, niveles y beneficios configurables, límites por nivel e individuales, vista del cliente y aislamiento de datos. Los niveles son etiquetas configurables, no categorías fijas del producto. Completada el 2026-11-30; balances y movimientos quedan para la fase 3.

### Fase 3 — Ledger y balances internos

Movimientos internos, consultas e historial, consistencia e idempotencia. Ledger inmutable: toda rectificación genera un asiento compensatorio enlazado; ninguna transacción histórica se elimina o modifica. Sin pagos externos. Implementada el 2026-11-30; pendiente de prueba manual del usuario.

### Fase 4 — CRM de clientes

CRM operativo de clientes: búsqueda, filtros por estado, perfil, estado de cuenta, notas internas y timeline de auditoría y notas. Los datos privados del CRM nunca se exponen al portal. Implementada el 2026-11-30; pendiente de prueba manual del usuario.

### Fase 5 — Leads y equipos

Clientes/leads unificados, equipos, asignación y reasignación de responsables, seguimiento e historial, con aislamiento por equipo. Implementada; pendiente de prueba manual.

### Fase 6 — Gestión de posiciones

Creación, modificación y cierre de posiciones internas, historial de cambios auditado, precios de referencia, volumen, Stop Loss/Take Profit y P/L, con controles por rol, equipo y cuenta. Las referencias son manuales hasta conectar datos de mercado en fase 8; ninguna orden se envía a un mercado. Implementada; pendiente de prueba manual.

### Fase 7 — Risk Management y Margin Call

Límites por cuenta/nivel/cliente, cálculos de equity, margen usado/libre y nivel de margen; umbrales configurables para `Margin Warning`, `Margin Call` y `Critical Margin`, alertas e historial. No liquidación automática.

### Fase 8 — Gráficos CoinGecko

Adaptador de mercado backend, búsqueda de activos, datos OHLC históricos, instrumentos y temporalidades disponibles, gráficos y caché/rate limit. No mostrar precios inventados; mostrar atribución de proveedor y granularidad real. CoinGecko Demo solo para desarrollo/no comercial; confirmar licencia paga para producto comercial.

### Fase 9 — Operations Dashboard

Vistas globales y particulares según permisos para clientes, operaciones, transacciones, leads, posiciones abiertas/cerradas, Margin Calls, actividad de operadores, comunicaciones y tareas. Métricas derivadas únicamente de registros persistidos.

### Fase 10 — Chat y comunicaciones

Bandeja de soporte, conversaciones cliente/CRM, asignación, historial, estados y comentarios internos. Sin IA.

### Fase 11 — Promociones y notificaciones

Campañas, targeting por nivel/cliente, frecuencia, dismissals y centro de notificaciones.

### Fase 12 — Acceso administrativo a cuentas

Impersonación administrativa segura y temporal: abrir la experiencia del cliente sin conocer su contraseña. Registrar administrador, cliente, inicio/fin y duración, motivo y acciones de sesión; permitir revocación y restringir operaciones sensibles. La sesión debe identificar al operador en todo momento y no debe convertirse en acceso anónimo.

### Fase 13 — QA y producción

Revisión integral, seguridad, índices, accesibilidad, rendimiento y responsividad; pruebas, builds, Docker, despliegue y documentación API/operativa.

## Reglas transversales

- El portal de clientes y el CRM son frontends separados que usan el mismo backend modular y la misma base MongoDB.
- No introducir datos ficticios de clientes, saldos, operaciones o mercado en entornos de producto.
- Ningún permiso se aplica solo en frontend. Registrar las acciones administrativas y financieras.
- No introducir trading real, brokers, pagos, pasarelas ni blockchain.
- Usar commits descriptivos Conventional Commits por fase y detenerse al cierre de cada una.
