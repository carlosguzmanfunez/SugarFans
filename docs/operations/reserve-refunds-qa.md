# Devoluciones de Reserve: preparación y certificación QA

Actualizado el 20 de diciembre de 2026, hora de Honduras.

## Alcance y límites

El envío de devoluciones continúa permitido únicamente con PayPal Sandbox y RESERVE_REFUNDS_ENABLED=true. El modo LIVE sigue rechazándolo aunque alguien active esa variable. Este trabajo no habilita cobros ni pagos reales.

El administrador revisa y aprueba la solicitud. La aplicación comprueba esa decisión antes de pedir una conexión a PayPal. Una devolución ya completada devuelve su estado guardado sin volver a contactar al proveedor. Los importes proceden de la solicitud aprobada, nunca del navegador, y deben ser positivos con precisión de centavos.

Una falla de autenticación con PayPal deja libre el intento de envío. Una respuesta perdida después de enviar conserva el bloqueo: no se crea otro envío. Se concilia el comprobante canónico o el aviso firmado del proveedor. Repetir ese aviso no duplica la devolución ni el cargo al creador.

## Reglas que se conservan

- Incumplimiento o cancelación del creador: devolución íntegra al fan. El costo de cobro comprobado que PayPal no devuelve se recupera del creador mediante un ajuste separado y documentado.
- Cancelación voluntaria con 24 horas o más: se aplica la comisión de cobro y el cargo por servicio del 10% ya establecidos. Con menos de 24 horas se conserva la regla del 50% y la comisión de cobro.
- Derechos legales de devolución: revisión administrativa, sin tratarlos como cancelación voluntaria sancionable.
- La devolución al medio original no emite Créditos adicionales.
- La venta original se conserva; los comprobantes y ajustes posteriores quedan registrados por separado.
- Un costo estimado no se presenta como comisión real comprobada.

## Pruebas reproducibles locales

Requieren PostgreSQL local y una base desechable fr_*. El harness rechaza servidores remotos.

En PowerShell, configurar PGHOST=127.0.0.1, PGPORT y PGUSER del servidor local y añadir su carpeta bin a PATH. Después ejecutar:

- npm run test:reserve-refund-api: 23 casos de la API real con PostgreSQL real y proveedor ficticio, incluidos complementos, cierre, concurrencia y respuestas perdidas.
- node e2e/reserve-refund-fee-postgres.mjs: 8 casos de importes y cargos.
- node e2e/reserve-cancellation-postgres.mjs: 14 casos de cancelaciones, Créditos y acceso.
- node e2e/reserve-controls-postgres.mjs: 19 casos de límites, derechos legales, comisión del creador y concurrencia.
- node e2e/paypal-api.mjs: regresión general de PayPal sin proveedores externos.
- Tras compilar en modo offline, node e2e/reserve-controls-ui.mjs: 4 comprobaciones de interfaz.
- npm run test:reserve-refund-fee-ui: 3 comprobaciones del resumen del fan y del administrador, con todos los envíos offline apagados.

También se ejecutan typecheck, build y git diff --check.

Los 64 casos de PostgreSQL y los 7 casos de interfaz están aprobados. Los ensayos locales no acreditan por sí solos entregas nativas de PayPal. Las pruebas conectadas y su resolución se describen abajo.

## Preparación conectada

Base exclusiva de pruebas: pcxblbctafwmijfcwgdd.

Se aplicaron únicamente en QA las correcciones existentes de cargo por cancelación anticipada y redondeo de pérdidas. No se ejecutó db push del proyecto principal contra QA ni se reemplazó su historial.

Las pruebas conectadas usan una publicación Preview protegida de Vercel. Su conexión de base se fija a QA; PayPal se fija a Sandbox; los correos y el cron de esa publicación están desactivados. No se promueve al dominio principal.

Las credenciales y sesiones del ensayo se conservan mediante protección local de Windows fuera del repositorio. No se incluyen en los reportes. El acceso a la publicación protegida usa la autenticación existente de Vercel.

## Ejecución nativa del 20 de diciembre y resolución

Las reservas iniciales vencieron sin pago. El servidor rechazó capturarlas con estado 409, sin crear ventas; su historial se conservó. Se prepararon dos reservas nuevas y el comprador aprobó sus órdenes con la cuenta Personal Sandbox.

Ambos pagos ficticios de USD 25 se capturaron y ambas devoluciones están COMPLETED en los comprobantes de PayPal:

| Caso | Devuelto al fan | Comisión original comprobada | Comisión reintegrada por Sandbox | Comisión finalmente retenida |
| --- | --- | --- | --- | --- |
| Cancelación del creador | USD 25,00 | USD 1,53 | USD 1,53 | USD 0,00 |
| Cancelación voluntaria anticipada | USD 20,97 | USD 1,53 | USD 1,03 | USD 0,50 |

La devolución voluntaria inicial se calculó como USD 25,00 menos USD 1,53 de comisión original menos USD 2,50 por cancelación. PayPal debitó al negocio USD 19,94 para devolver USD 20,97 al fan, al reintegrar USD 1,03 de comisión. El usuario indicó que ese saldo debe devolverse al fan y autorizó complementos vinculados al mismo cobro, conservando el registro original. El comportamiento Sandbox no acredita las tarifas ni la devolución de comisiones de una cuenta comercial real.

Se verificaron un único intento de envío por solicitud, rechazo al fan que intenta ejecutarla, conservación de la venta original, ausencia de Créditos duplicados y libros equilibrados. En la cancelación del creador no se le cargó una comisión que PayPal ya devolvió.

La cancelación parcial abrió el caso de revisión y la retención previstos para una comisión reintegrada. Inicialmente el cálculo genérico dejó USD 0,72 redondeados como remanente del creador, protegido por la retención. El ensayo que exigía remanente cero falló; se conservó esa evidencia y se corrigió el proceso, sin cambiar el criterio ni borrar registros para marcarlo aprobado.

El proceso supervisado registra una obligación a favor del fan, separada de las ganancias del creador y vinculada a la reserva original. El saldo se deriva del pago menos el cargo de cancelación menos el costo efectivamente retenido por PayPal menos lo ya reembolsado. Los complementos se aprueban con una vista vigente, nunca con el importe del navegador. Solo se permite un complemento sin completar por solicitud, con un máximo seguro de ocho. Una respuesta incierta no autoriza un envío nuevo; se recupera el mismo comprobante.

El primer complemento de USD 1,03 produjo otro reintegro de comisión de USD 0,05; al devolverlo apareció USD 0,01 adicional. Se devolvió ese centavo y el saldo quedó en cero. Los tres complementos están COMPLETED en el mismo cobro y no crean ventas ni Créditos. El resumen final de la reserva es:

| Destino | USD |
| --- | ---: |
| Total devuelto al fan | 22,06 |
| Costo final retenido por Sandbox | 0,44 |
| Cargo de cancelación | 2,50 |
| **Pago original** | **25,00** |

Las ganancias del creador por este servicio cancelado son cero. Una protección impide que la regla antigua de cobertura restituya esas ganancias al clasificar al fan como responsable de la cancelación. La atribución se documenta sin activar cobertura de Fans Reserve.

La revisión se cierra con comprobantes y saldo pendiente cero. La liberación de la retención utiliza la actuación existente del expediente en una petición posterior: la evaluación conjunta agotaba el tiempo de consulta de QA. No se elevó ningún límite de tiempo o permiso y no se eliminaron comprobaciones. En el ensayo se cerraron las revisiones completa y parcial y se liberó solo la retención correspondiente, después de verificar todos sus requisitos.

Estado final: **los dos casos ensayados están verificados en QA**, con libros operativos equilibrados y obligación del fan en cero. Esto no es una certificación bancaria, fiscal ni de toda la plataforma; LIVE continúa apagado para esta función. No corresponde repetir los pagos ni los envíos ya completados.

La evidencia se conserva fuera del repositorio, en outputs/devoluciones-qa-2026-12-17/: CIERRE-DEVOLUCION.md, native-settlement-final-audit.json, canonical-refunds-after-settlement.json, native-fee-case-closure.json, fee-complement-regression.log, refund-fee-ui-results.json y main-safety-after-settlement.json. Los ensayos iniciales incompletos y el NO-GO original se conservan como historia, sin sobrescribirlos.

Se aplicaron solo a QA las migraciones reserve_refund_fee_settlement, reserve_refund_fee_closure y reserve_refund_fee_finish_timeout. Los asesores identifican dos tablas privadas sin políticas (acceso directo revocado, intencional) y cinco funciones administrativas con SECURITY DEFINER (assert_admin obligatorio, accesos comprobados). No se concedieron nuevos accesos anónimos. Las advertencias anteriores ajenas a este cambio se conservan en la evidencia.

La versión principal mantiene apagados sus controles de envío de pagos. Activar devoluciones LIVE requerirá una entrega posterior, con autorización comercial y operativa correspondiente.

