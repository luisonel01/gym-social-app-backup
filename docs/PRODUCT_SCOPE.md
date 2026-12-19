# GYM SOCIAL — alcance de producto

## Principio de producto
Una plataforma común para varios gimnasios. Cada gimnasio opera una comunidad y administra a sus miembros, pero la infraestructura y la aplicación son compartidas.

## Tipos de cuenta
- Socio: perfil, comunidad, rachas, historial, rankings y retos.
- Personal (`staff`): revisión de levantamientos y lectura de asistencias del gimnasio.
- Administrador (`admin`): gestión operativa, retos, configuración de pantalla e invitaciones.
- Propietario (`owner`): control del gimnasio y administradores.

## Decisiones de producto preservadas
- Comunidad es un feed único por gimnasio, sin comentarios y sin pestañas internas.
- Publicaciones con foto/video, texto y Me gusta.
- Perfil con descripción máxima de 90 caracteres.
- Perfiles y redes se comparten según visibilidad y decisión del usuario.
- La foto/QR de pantalla requiere consentimiento independiente.
- La asistencia se detecta por entrada y salida desde el sistema del gimnasio; mínimo de 30 minutos.
- Se tolera un día sin sesión entre sesiones válidas; dos días consecutivos sin sesión cortan la racha.
- Los rankings son mensuales y solo incluyen marcas verificadas por personal autorizado.
- Los retos los publica la administración del gimnasio.

## Pendiente antes de piloto real
1. Confirmar qué sistema de control de acceso utiliza el primer gimnasio piloto y adaptar el bridge/API al fabricante.
2. Probar el flujo real de entrada/salida con el dispositivo instalado; cada gimnasio ya puede generar su clave propia y vincular identificadores desde Administración.
3. Añadir flujo visual de solicitud/aceptación para seguir perfiles.
4. Crear pantalla pública `/screen/[gymSlug]` con rotación segura de perfiles opt-in y QR.
5. Terminar criterios de levantamiento por ejercicio y formulario de verificación (técnica, rango de movimiento, observaciones, juez).
6. Añadir reporte/bloqueo de contenido y proceso de moderación.
7. Hacer pruebas de seguridad, privacidad, rendimiento de video y respaldo antes de producción.
