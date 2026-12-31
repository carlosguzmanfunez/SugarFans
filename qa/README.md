# Entorno independiente de pruebas

Las conexiones y las credenciales reales de QA se guardan fuera del repositorio y en el proyecto Vercel `fansreserve-reserve-qa`. No se incluyen aquí claves privadas, sesiones, archivos de identidad ni datos financieros del ensayo.

`overlays/` conserva exclusivamente las variantes que se utilizaron en QA para aislar proveedores y reducir funciones publicadas. Son archivos de referencia para copiar sobre una copia independiente de pruebas. **No reemplazan los controladores de `api/` en el proyecto principal.** Las importaciones relativas de cada archivo se resuelven una vez copiado a su ubicación final.

Antes de publicar una copia QA:

1. Comprobar que `.vercel/project.json` identifica `prj_TCqd19p4bgQhwRUBjQ09OtH1FHXf`, del equipo `team_5axAM53jBledKDALFR7U3WQj`.
2. Configurar explícitamente Supabase QA `pcxblbctafwmijfcwgdd` y las conexiones exclusivas de pruebas de los proveedores. No reutilizar secretos LIVE.
3. Mantener las tareas de pago y las devoluciones reales desactivadas. La variante QA de `vercel.json` no publica cron ni el controlador PayPal.
4. Ejecutar TypeScript, compilación y los ensayos necesarios antes de publicar. Revisar que ningún archivo público contenga secretos.

Los cambios generales de recuperación de publicaciones, fotos y borradores están en `src/`, con una regresión repetible mediante `npm run test:post-recovery`. No dependen de copiar un controlador QA al proyecto principal.

La dirección de regreso de autenticación se configura en Supabase QA; no es una migración ni una modificación que pueda fusionarse como código. El propietario ya la guardó y se comprobó que los enlaces regresan a la dirección QA.
