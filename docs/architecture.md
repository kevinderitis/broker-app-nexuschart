# NEXUSCHART: arquitectura y decisiones técnicas

**Estado:** fases 0–10 implementadas y validadas por el usuario; fase 11 en implementación. Fases 12–13 pendientes.

**Actualizado:** 2026-11-30

## 1. Alcance y límites

NEXUSCHART será una plataforma independiente de gestión de cuentas, simulación de posiciones internas y operaciones CRM. No es un broker: no ejecuta órdenes reales ni se conecta a brokers, exchanges, pasarelas de pago o blockchains. Las compras y ventas de la aplicación representan posiciones internas. Los precios de mercado externos solo alimentan gráficos y cálculos internos autorizados.

El portal de clientes y el CRM administrativo serán aplicaciones frontend separadas. Compartirán una API backend modular y una única base de datos MongoDB. La lógica de negocio y autorización residirá en el backend; futuras aplicaciones móviles e integraciones podrán usar la misma API.

## 2. Estado del repositorio

El repositorio ya contiene una aplicación en desarrollo organizada como monorepo npm: `apps/api` (NestJS/Mongoose), `apps/crm` (React/Vite) y `apps/portal` (React/Vite). Este documento describe la arquitectura implementada y las decisiones pendientes, no solo una propuesta inicial.

El CRM y el portal son frontends separados, con una API y una base de datos comunes. La lógica y las reglas de acceso pertenecen a la API. El estado funcional por fase se mantiene en `docs/roadmap.md`: la fase 7 es la fase actual hasta que el usuario confirme la revisión del portal y CRM; fase 8 es la siguiente.

## 3. Arquitectura propuesta

### Aplicaciones

- **Portal de clientes:** React, TypeScript, Vite y React Router.
- **CRM interno:** una aplicación React separada, con navegación y permisos propios.
- **API:** NestJS con TypeScript, REST versionada, módulos de dominio y validación de entradas.
- **Persistencia:** MongoDB con Mongoose. Una base de datos; colecciones segregadas por dominio y referencias explícitas.
- **Infraestructura:** configuraciones independientes por entorno, secretos en variables de entorno, Docker y registros estructurados. No incluir secretos en el repositorio.

La separación frontend no es una frontera de seguridad: cada endpoint debe autorizar la acción y el alcance de datos. La autorización combinará roles y permisos granulares con el ámbito de asignación (equipo/cliente). El acceso del cliente autenticado se limitará a sus propios registros.

### Módulos backend

Módulos implementados: `auth`, `account-management` (usuarios, cuentas y niveles), `ledger`, `crm`, `leads` (asignación y equipos), `positions`, `risk` y `audit`. `market-data`, `communications`, `notifications` y `admin-access` son fases futuras. Las colecciones principales incluyen `users`, `accounts`, niveles de cuenta, asientos del ledger, notas CRM, posiciones, alertas de riesgo y eventos de auditoría. Los frontends consultan la API y no acceden directamente a MongoDB.

### Datos financieros y auditoría

- Usar importes decimales exactos (por ejemplo, `Decimal128` más moneda explícita), nunca `float` binario para dinero.
- El ledger será append-only: cada acreditación, débito o ajuste genera un asiento persistente. Una corrección se registra como movimiento compensatorio que referencia el original; no se borra ni reescribe el movimiento original.
- Las operaciones administrativas de clientes, cuentas y niveles dejan eventos append-only con actor, rol, sujeto, acción, correlación y resultado. No se registran contraseñas ni tokens.
- Las mutaciones de saldo deberán ser atómicas, idempotentes y auditadas. El saldo debe derivarse del ledger o mantenerse como proyección reconciliable dentro de una transacción MongoDB cuando la topología lo permita.
- La fase 3 mantiene `accounts.balance` como proyección de saldo actualizada junto al asiento y auditoría en una única transacción. Por eso MongoDB debe ejecutarse como Replica Set, incluso en desarrollo local.
- Las notas internas del CRM se guardan en `customer_notes` como registros append-only. El portal no tiene endpoints para leerlas; el timeline del CRM combina esas notas con eventos exitosos de auditoría del cliente y su cuenta.
- Los eventos de auditoría registrarán actor, sujeto afectado, acción, fecha/hora UTC, resultado y contexto suficiente. No guardar contraseñas, tokens ni secretos en logs.
- La impersonación administrativa será una sesión temporal explícita, revocable y vinculada al administrador y cliente. El registro incluirá inicio, fin/duración, motivo y acciones realizadas. La sesión mantiene el rol del cliente y permite todo lo que ese cliente puede hacer; sigue atribuyendo acciones al administrador. Nunca expone ni reutiliza la contraseña del cliente.

La API conserva `accounts.balance` como proyección y actualiza el saldo junto al asiento del ledger en transacción. Los asientos usan una clave de idempotencia; las correcciones apuntan al movimiento original. Los movimientos normales no comparten un valor nulo en el índice único de `correctionOf`.

### Riesgo y posiciones

Las posiciones son registros internos, no órdenes ejecutables en mercados. La fase 6 persiste apertura, modificaciones, cierre, Stop Loss/Take Profit y precios de referencia en una colección propia; las acciones quedan auditadas y el P/L se calcula con decimal escalado. Hasta integrar datos de mercado en fase 8, el precio de referencia se administra manualmente.

La fase 7 calcula equity, margen utilizado, margen libre y nivel de margen. Umbrales heredados por nivel o sobreescritos por cuenta generan `Margin Warning`, `Margin Call` y `Critical Margin`; el orden debe ser `warning > call > critical`. El monitor backend revisa las cuentas periódicamente y conserva las transiciones en `risk_alerts`. Los cálculos usan los precios de referencia disponibles y no convierten divisas. No se implementa liquidación automática.

El estado de una cuenta (`ACTIVE`, `SUSPENDED` o `CLOSED`) regula su operativa, pero no debe borrar el acceso de su customer a la información de perfil, saldo, límites o historial. La consulta propia de cuenta, ledger y riesgo identifica primero el vínculo por `userId`; el estado se presenta como dato de la cuenta y no se utiliza como filtro de existencia.

**Validación pendiente de fase 7:** comprobar en una sesión customer que el portal muestra información de cuenta, saldo, límites y movimientos; comprobar en CRM guardar límites individuales y revisar el cálculo/alertas. La compilación de API se realizó después de los últimos cambios de consulta de cuenta; la aceptación funcional aún depende de la revisión del usuario.

### Datos de mercado y gráficos

La integración con CoinGecko irá detrás de un adaptador backend con claves solo en servidor, caché, límites de llamadas, manejo de errores y atribución visible. La API Demo es adecuada para desarrollo, pero la documentación oficial indica que no incluye derechos comerciales para un producto vendido; esos derechos requieren plan pago. El plan Demo publica actualmente 10.000 llamadas/créditos mensuales y 100 llamadas por minuto. La disponibilidad y granularidad histórica dependen del endpoint y plan: se debe comunicar el intervalo realmente devuelto y no simular datos faltantes.

**Decisión recomendada para gráficos:** TradingView Lightweight Charts. Su licencia es Apache 2.0 y permite uso comercial bajo sus condiciones; la documentación requiere incluir el aviso NOTICE y atribuir/enlazar TradingView en una página pública (el logo de atribución del gráfico puede satisfacer el enlace). ECharts (Apache 2.0) es alternativa si la experiencia requerida excede las capacidades financieras de Lightweight Charts. Three.js no es necesario para gráficos financieros 2D convencionales y elevaría el esfuerzo de interacción/accesibilidad.

## 4. Estrategia de seguridad

- JWT de acceso de corta duración y refresh tokens rotatorios almacenados de forma segura (hash en servidor; cookie `HttpOnly`, `Secure`, `SameSite` donde aplique), revocables por sesión.
- Contraseñas con Argon2id o bcrypt con parámetros revisados al implementar.
- Roles iniciales: `MANAGER`, `TEAM_LEADER`, `OPERATOR` para el CRM y `CUSTOMER` para el portal; permisos comprobados en backend y filtrado por asignaciones.
- MFA, protección contra fuerza bruta, validación de sesión, CSRF cuando se usen cookies, CORS restringido y rate limiting se definen en fase de autenticación/QA.
- Acciones financieras, cambios de configuración, asignaciones y acceso administrativo a cuenta requieren auditoría.
- El contenido del CRM (notas internas, comunicaciones, impersonación) se separa del portal mediante controles API y DTOs; ocultarlo solo en UI no basta.

## 5. Decisiones pendientes de implementación

Se resolverán al llegar a la fase correspondiente: despliegue y topología MongoDB; proveedor de correo/notificaciones; política de retención y exportación de datos; permisos exactos por operación; plan comercial de CoinGecko y cuotas reales; y requisitos jurisdiccionales de privacidad. No son bloqueantes para el documento de arquitectura, pero sí para producción.

## 6. Referencias verificadas (consulta: 2026-11-29)

- [TradingView Lightweight Charts: licencia y atribución](https://github.com/tradingview/lightweight-charts#license): Apache 2.0 y requisitos de aviso/atribución.
- [Apache ECharts: descarga y licencia](https://echarts.apache.org/en/download.html): Apache 2.0.
- [CoinGecko: derechos de uso comercial](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses): Demo no incluye derechos comerciales; planes pagos incluyen derechos comerciales estándar según condiciones.
- [CoinGecko: precios, límites y capacidades](https://www.coingecko.com/en/api): límites publicados y oferta de API.
- [CoinGecko: granularidad histórica](https://support.coingecko.com/articles/5723073761-what-granularity-do-you-support-for-historical-data): granularidad y rango varían por plan.

Las condiciones comerciales, límites y versiones pueden cambiar; verificar las páginas oficiales de nuevo antes de contratar o desplegar la integración.
