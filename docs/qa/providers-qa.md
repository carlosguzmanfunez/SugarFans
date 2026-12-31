# Proveedores: comprobaciones de QA

Validación del 21 de diciembre de 2026 (Honduras), base b0265e2ec366c0373efd5016050f443488236572. Se aprobaron 144 comprobaciones y recorridos en 16 suites. Incluye dos recorridos completos del perfil, contados una vez cada uno. TypeScript y compilación aprobados. Sin cobros ni pagos reales.

La prueba de Supabase Storage se hizo con servicio real en pcxblbctafwmijfcwgdd: carga, revisión pendiente, aprobación manual de administración, acceso con suscripción, reproducción en navegador, retiro de acceso y vencimiento del enlace. Se eliminaron los archivos, publicaciones y suscripciones ficticias de este ensayo; no se generaron transacciones.

Se encontró QA sin la protección de texto exclusivo que producción sí conserva. Se restauró solo en QA la migración ya existente 20261103000005_locked_post_text.sql, registrada como align_qa_locked_post_text; la repetición real aprobó sus 8 casos. No se cambió producción.

En api/_bunny.ts, el progreso 100 podía imponerse al estado UploadFailed de la API de consulta. Ahora la copia solo se considera lista cuando la API devuelve Finished (4). Los estados Error (5), UploadFailed (6), Transcoding (3) y un valor desconocido con progreso 100 tienen cobertura de regresión. La enumeración utilizada es VideoModelStatus de GET /videos, no la enumeración de los webhooks. Fuente: https://video.bunnycdn.com/openapi/bunnynet-video-api.public.json.

Bunny, Sightengine, Didit, Resend y los servicios de avisos se ensayaron localmente con respuestas sustituidas; los avisos también usaron un receptor HTTPS local. Esto no certifica el procesamiento real ni la entrega a una persona. No se encontró configuración de Bunny, Sightengine o Didit en los tres proyectos dedicados de QA. Faltan esas conexiones exclusivas de prueba para cerrar sus recorridos completos, sin copiar credenciales de producción.

Los ensayos de interfaz se actualizaron al contexto de autenticación actual, al inicio del creador, a reproducir al elegir un video y a ocultar el texto del contenido bloqueado. La prueba de avisos solo permite su falso servicio de datos y su receptor local, sin depender de un dominio de producción.

Comandos locales: node e2e/bunny-video-api.mjs; node e2e/bunny-usage-api.mjs; node e2e/moderate-api.mjs; node e2e/didit-api.mjs; node e2e/mail-api.mjs; node e2e/push-api.mjs (OpenSSL en PATH); node e2e/public-provider-config.mjs; node e2e/media-moderation.mjs; node e2e/didit-kyc.mjs; node e2e/errors-email-db.mjs (PostgreSQL local explícito); node e2e/media-delivery.mjs; node e2e/media-profile.mjs (compilación offline); node e2e/bunny-player-ui.mjs; node e2e/admin-bunny-usage-ui.mjs; node e2e/push-device-state.mjs.

Evidencia del operador: outputs/proveedores-qa-2026-12-21/REPORTE.md en su espacio de trabajo. Credenciales y operadores de nube permanecen fuera del repositorio. Sin push, merge ni despliegue.
