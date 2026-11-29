# NEXUSCHART: arquitectura y decisiones técnicas

**Estado:** fases 0–6 implementadas; fases 3–6 pendientes de validación manual

**Fecha:** 2026-11-29

## 1. Alcance y límites

NEXUSCHART será una plataforma independiente de gestión de cuentas, simulación de posiciones internas y operaciones CRM. No es un broker: no ejecuta órdenes reales ni se conecta a brokers, exchanges, pasarelas de pago o blockchains. Las compras y ventas de la aplicación representan posiciones internas. Los precios de mercado externos solo alimentan gráficos y cálculos internos autorizados.

El portal de clientes y el CRM administrativo serán aplicaciones frontend separadas. Compartirán una API backend modular y una única base de datos MongoDB. La lógica de negocio y autorización residirá en el backend; futuras aplicaciones móviles e integraciones podrán usar la misma API.

## 2. Inspección del repositorio

- El directorio de trabajo no contiene archivos de proyecto.
- No hay `AGENTS.md`, manifiestos de dependencias, configuración, código, documentación previa ni historial Git.
- Por tanto, no hay tecnología existente que preservar ni dependencias que auditar. La arquitectura de abajo es una propuesta inicial, no una descripción de código ya implementado.

## 3. Arquitectura propuesta

### Aplicaciones

- **Portal de clientes:** React, TypeScript, Vite y React Router.
- **CRM interno:** una aplicación React separada, con navegación y permisos propios.
- **API:** NestJS con TypeScript, REST versionada, módulos de dominio y validación de entradas.
- **Persistencia:** MongoDB con Mongoose. Una base de datos; colecciones segregadas por dominio y referencias explícitas.
- **Infraestructura:** configuraciones independientes por entorno, secretos en variables de entorno, Docker y registros estructurados. No incluir secretos en el repositorio.

La separación frontend no es una frontera de seguridad: cada endpoint debe autorizar la acción y el alcance de datos. La autorización combinará roles y permisos granulares con el ámbito de asignación (equipo/cliente). El acceso del cliente autenticado se limitará a sus propios registros.

### Módulos backend previstos

`auth`, `users`, `accounts`, `account-levels`, `ledger`, `crm`, `leads`, `positions`, `risk`, `market-data`, `communications`, `notifications`, `audit` y `admin-access`. La fase 2 separa las colecciones `users`, `accounts` y `account_levels`; las acciones de esta fase escriben eventos append-only en `audit_events`. Los módulos publicarán servicios y contratos API; no escribirán directamente en las colecciones de otros dominios.

### Datos financieros y auditoría

- Usar importes decimales exactos (por ejemplo, `Decimal128` más moneda explícita), nunca `float` binario para dinero.
- El ledger será append-only: cada acreditación, débito o ajuste genera un asiento persistente. Una corrección se registra como movimiento compensatorio que referencia el original; no se borra ni reescribe el movimiento original.
- Las operaciones administrativas de clientes, cuentas y niveles dejan eventos append-only con actor, rol, sujeto, acción, correlación y resultado. No se registran contraseñas ni tokens.
- Las mutaciones de saldo deberán ser atómicas, idempotentes y auditadas. El saldo debe derivarse del ledger o mantenerse como proyección reconciliable dentro de una transacción MongoDB cuando la topología lo permita.
- La fase 3 mantiene `accounts.balance` como proyección de saldo actualizada junto al asiento y auditoría en una única transacción. Por eso MongoDB debe ejecutarse como Replica Set, incluso en desarrollo local.
- Las notas internas del CRM se guardan en `customer_notes` como registros append-only. El portal no tiene endpoints para leerlas; el timeline del CRM combina esas notas con eventos exitosos de auditoría del cliente y su cuenta.
- Los eventos de auditoría registrarán actor, sujeto afectado, acción, fecha/hora UTC, resultado y contexto suficiente. No guardar contraseñas, tokens ni secretos en logs.
- La impersonación administrativa será una sesión temporal explícita, revocable y vinculada al administrador y cliente. El registro incluirá inicio, fin/duración, motivo, acciones realizadas y acciones sensibles restringidas. Nunca expone ni reutiliza la contraseña del cliente.

### Riesgo y posiciones

Las posiciones son registros internos, no órdenes ejecutables en mercados. La fase 6 persiste apertura, modificaciones, cierre, Stop Loss/Take Profit y precios de referencia en una colección propia; las acciones quedan auditadas y el P/L se calcula con decimal escalado. Hasta integrar datos de mercado en fase 8, el precio de referencia se administra manualmente por un manager. Las validaciones de límites se ejecutan en backend. El monitoreo de margen calculará equity, margen utilizado, margen libre y nivel de margen a partir de datos internos y precios disponibles. Umbrales configurables podrán producir estados `Margin Warning`, `Margin Call` y `Critical Margin`; los umbrales podrán variar por nivel y cuenta. Las alertas y transiciones se guardarán como eventos. No se implementará liquidación automática.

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
