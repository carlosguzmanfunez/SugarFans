# Reserve: revisión de desconexiones

Las constancias deben marcar para revisión los avisos de problemas de conexión durante el servicio y una duración confirmada menor a la reservada. Los avisos del navegador no prueban duración ni responsabilidad y nunca restan tiempo, autorizan pagos o aplican sanciones por sí solos.

La evidencia de tiempo usa únicamente intervalos cerrados por los avisos autenticados de LiveKit. Se conserva el intervalo de cada sesión, se excluye la preparación y no se duplica tiempo cuando hay dispositivos simultáneos. Una desconexión definitiva debe permitir volver a la misma reserva y reintentar un fallo de acceso.

Validación del 21 de diciembre de 2026 (Honduras): 23 casos de sesión/API, 9 de criterios administrativos, 13 nativos locales, 15 de PostgreSQL de sesiones, 7 de PostgreSQL administrativo, 8 de interfaz y 5 en conexión de nube QA: 80 aprobados. TypeScript y compilación aprobados. El ensayo en nube usa el servidor QA existente y una página SDK aislada; la corrección de las pantallas se validó localmente. No sustituye una prueba física actual con dos teléfonos y pérdida de cobertura.

La primera llamada en nube se ejecutó antes de su horario por una diferencia del reloj local y se excluyó correctamente. La repetición usó la hora del servidor. Las protecciones de identidad, reserva única y horarios ocupados se conservaron. No se ejecutaron cobros ni pagos; los controles de pagos a creadores permanecieron apagados en QA y producción.

Los operadores de nube y sus credenciales no forman parte del repositorio. Evidencia local de la sesión: outputs/reserve-reconexion-qa-2026-12-21/REPORTE.md en el espacio de trabajo del operador.
