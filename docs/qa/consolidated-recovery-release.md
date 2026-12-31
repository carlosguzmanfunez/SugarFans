# Consolidación de correcciones de las sesiones de diciembre

Entrega iniciada el 29 y continuada el 31 de diciembre de 2026. Reúne el trabajo que se encontraba en copias separadas basadas en `b0265e2`.

## Cambios reunidos

- Recuperación de publicaciones con una referencia estable: un reintento no duplica ni sobrescribe el envío original.
- Recuperación de archivos con la misma ruta y comprobación de sus bytes. No se borra una foto ante una confirmación incierta.
- Borrador local separado por cuenta y perfil, incluyendo archivo y privacidad; descarte explícito y limpieza tras éxito confirmado.
- Aviso y página estática sin internet, sin reenviar automáticamente publicaciones o pagos ni guardar contenido privado en la caché de páginas.
- Preparación de fotos del celular conservada: se realiza antes de guardar el archivo del borrador; un reintento con referencia estable no vuelve a comprimirlo.
- Contador de publicaciones reales corregido y eliminación de la opción Evento del selector de Arte y Creatividad.
- Reconexión de Reserve y constancias: advertencias de conexión para revisión, sin inventar duración de interrupciones ni responsabilidad y sin decidir sanciones o pagos automáticamente.
- Bunny: un video solo se considera listo con el estado final correcto del proveedor; el progreso de 100% no convierte un fallo en un video listo.
- Devoluciones de prueba: aprobación previa, validación de importes, recuperación de respuestas perdidas y ajustes enlazados al cobro original. Conserva sus comprobantes.
- Vite 6.4.6 y semver 6.3.2; regresiones históricas ajustadas al comportamiento actual y a Windows.
- Respaldo de las variantes de aislamiento QA en `qa/overlays/`, fuera de los controladores que atienden el proyecto principal.
- Eliminación del archivo accidental `NUL`, que impedía extraer el repositorio en Windows. Sus 15 bytes se respaldaron localmente antes de retirarlo; no es un archivo de la aplicación.

Los reportes de `docs/operations/reserve-refunds-qa.md`, `docs/qa/providers-qa.md` y `docs/qa/reserve-reconnection.md` conservan las fechas, resultados y límites de sus ensayos originales. Sus menciones históricas a trabajo sin publicar describen esas fechas, no excluyen el código de esta consolidación.

## Resguardos

La ejecución de devoluciones requiere a la vez Sandbox y `RESERVE_REFUNDS_ENABLED=true`; LIVE sigue denegado incluso si alguien activa esa variable. Las acciones nuevas de ajuste se ocultan y se deniegan fuera de ese modo. El código no cambia planes, conexiones, credenciales ni controles de pagos.

Las tres migraciones de liquidación de comisiones se conservan como código y se probaron en PostgreSQL local y QA. Esta entrega no las ejecuta en la base principal. No hay ninguna tarea de CI que las aplique a producción como parte de esta entrega. Los campos adicionales de las pantallas son opcionales; la ejecución nueva permanece cerrada fuera de Sandbox.

La dirección principal de autenticación QA ya fue corregida por el propietario y verificada con enlaces de prueba. No se debe copiar esa configuración al sitio principal.

## Verificación

- Instalación limpia y auditoría de dependencias.
- TypeScript y compilación completa, incluida la comprobación existente del calendario de pagos.
- Regresión portable de publicaciones y archivos: `npm run test:post-recovery` (sin conexiones externas ni credenciales).
- Diez suites de API con proveedores simulados y siete suites de PostgreSQL local desechable: devoluciones, cancelaciones, controles, asistencia y categorías.
- Preparación de fotos y pantallas de devoluciones, asistencia y contenido en computadora y móvil.

La revisión automática detectó que el ensayo mensual fijaba su reloj en octubre después de instalar las migraciones, dejando el límite histórico del calendario en el mes real de ejecución. Se alineó únicamente ese dato de la base local desechable con el reloj del ensayo. Las 18 comprobaciones mensuales volvieron a aprobar sin cambiar importes esperados, funciones financieras ni datos desplegados.

El recorrido de creación de experiencias todavía exigía la opción Evento en Arte y Creatividad. Se corrigió esa expectativa para comprobar su ausencia, conforme a la eliminación solicitada; se conserva el resto del recorrido, incluidos precios, horarios, categorías y edición de experiencias anteriores.

Los resultados detallados y los ensayos conectados de QA se conservan fuera del repositorio, en `outputs/fusion-correcciones-2026-12-29/` y los reportes de QA de diciembre. No se publican sesiones de acceso ni documentos personales.

Los ensayos anteriores no sustituyen la prueba física de bloquear y desbloquear el celular. Esa comprobación se realizará únicamente en QA, con un borrador de prueba y sin iniciar compras o pagos.
