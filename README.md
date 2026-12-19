# GYM SOCIAL — aplicación multi-gimnasio

Base de aplicación full-stack para convertir el prototipo visual en un producto con cuentas reales, gimnasios independientes y datos persistentes.

## Qué incluye esta entrega

- Next.js App Router + TypeScript.
- Supabase Auth con sesiones en cookies mediante `@supabase/ssr`.
- Perfiles reales, registro, inicio y cierre de sesión.
- Alta de gimnasios y unión mediante código de invitación.
- Roles por gimnasio: `owner`, `admin`, `staff`, `member`.
- Feed por gimnasio con foto/video, texto y Me gusta (sin comentarios, según la decisión del producto).
- Perfil breve, enlaces sociales, privacidad y consentimiento separado para aparecer en la pantalla del gimnasio.
- Rankings mensuales alimentados solo por marcas aprobadas.
- Envío de video de levantamiento y panel para aprobar/rechazar marcas.
- Creación de retos por parte del gimnasio.
- Historial de asistencia y regla para calcular racha con un día flexible entre sesiones válidas, usando la zona horaria del gimnasio.
- Mes de competencia asignado por base de datos según la zona horaria configurada para cada gimnasio.
- SQL con Row Level Security (RLS), bucket privado de publicaciones y buckets separados para fotos de perfil y videos de levantamientos (estos últimos solo se abren a toda la comunidad tras aprobarse).
- Plantilla de Supabase Edge Function para recibir eventos de entrada/salida del control de acceso.

## Requisitos

- Node.js 22 o superior recomendado.
- npm.
- Cuenta/proyecto en Supabase.

## 1. Instalar dependencias

```bash
npm install
```

## 2. Crear el proyecto Supabase

1. El archivo `.env.local` de este paquete ya contiene el Project URL y la Publishable key que compartiste para tu proyecto GYM SOCIAL.
2. No necesitas copiar las claves otra vez. Si en el futuro rotas la Publishable key, actualiza `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` en `.env.local`.
3. El archivo está configurado así (la clave se omite deliberadamente en esta guía):

```env
NEXT_PUBLIC_SUPABASE_URL=https://stfedhelogcazgndjaqh.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_[la clave que compartiste]
```

La clave publicable puede estar en el navegador porque las tablas están protegidas con RLS. **Nunca** pongas `service_role` ni `secret key` en variables `NEXT_PUBLIC_*` o en código del cliente.

## 3. Crear la base de datos

En Supabase abre **SQL Editor → New query**, pega el contenido de:

`supabase/migrations/202612050001_initial_schema.sql`

Ejecuta el script en SQL Editor. Esta versión puede volver a ejecutarse si una ejecución anterior se interrumpió: antes de crear políticas, elimina y recrea únicamente las políticas propias de GYM SOCIAL con los mismos nombres. No elimina tablas ni datos de socios. Crea tablas, funciones, políticas RLS, el ranking mensual y los buckets privados `gym-media`, `lift-media` y `profile-media`.

La migración usa el esquema `public` y las funciones de Supabase Auth/Storage.

## 4. Iniciar la aplicación

```bash
npm run dev
```

Abre `http://localhost:3000`.

1. Crea una cuenta.
2. Confirma el correo si Supabase tiene habilitada la confirmación.
3. Crea un gimnasio (tu usuario queda como propietario), o entra con un código de invitación.
4. Copia el código de invitación y úsalo en otra cuenta para probar la separación entre socio y gimnasio.
5. Publica fotos/videos desde Comunidad.
6. Envía un video de levantamiento desde Rankings; una cuenta con rol `owner`, `admin` o `staff` puede aprobarlo en Administración.

## 5. Registro automático de asistencia (hardware)

La app no ofrece un botón para que el socio se registre a sí mismo. La sesión se genera al recibir eventos del control de acceso:

- `entry`: el lector detectó la entrada.
- `exit`: el lector detectó la salida.
- Duración mínima válida: 30 minutos.
- La base de datos calcula la duración y establece `valid_session`.
- Los eventos externos se deduplican con `external_event_id`.
- Un día sin sesión entre dos días entrenados conserva la racha; dos días sin sesión consecutivos la rompen.

### 5.1 Asociar la tarjeta/identificador del gimnasio a una cuenta GYM SOCIAL

Cada dispositivo debe enviar un `member_ref` que la integración pueda resolver. El propietario o administrador puede vincular cada socio con el identificador de su tarjeta desde **Administración → Vincular tarjetas o identificadores**. También se puede realizar manualmente desde SQL Editor:

```sql
insert into public.gym_access_credentials (gym_id, user_id, external_member_ref)
values ('UUID_DEL_GIMNASIO', 'UUID_DEL_SOCIO', 'ID_DE_TARJETA_EN_EL_SISTEMA_DEL_GIMNASIO');
```

### 5.2 Desplegar el endpoint seguro

La Edge Function está en `supabase/functions/access-event/index.ts`.

Configura estos secretos desde Supabase:

- `SUPABASE_URL`: URL del proyecto.
- `SUPABASE_SERVICE_ROLE_KEY`: clave de servicio, solo en el entorno seguro de la función.

Cada gimnasio genera su propia clave desde **Administración → Registro automático de acceso**. La app genera una clave aleatoria en el navegador y solo guarda su huella SHA-256 en la base de datos. La clave se muestra una sola vez; al renovarla, la anterior queda invalidada. No uses una misma clave para todos los gimnasios.

Despliegue con Supabase CLI:

```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase secrets set SUPABASE_URL="https://TU_PROJECT_REF.supabase.co" SUPABASE_SERVICE_ROLE_KEY="TU_SERVICE_ROLE_KEY"
supabase functions deploy access-event --no-verify-jwt
```

El dispositivo/bridge del gimnasio debe mandar un `POST` a:

`https://TU_PROJECT_REF.supabase.co/functions/v1/access-event`

Cabecera requerida:

`x-gym-webhook-secret: CLAVE_UNICA_GENERADA_POR_ESE_GIMNASIO`

JSON de ejemplo:

```json
{
  "gym_id": "UUID_DEL_GIMNASIO",
  "member_ref": "ID_DE_TARJETA_EN_EL_SISTEMA_DEL_GIMNASIO",
  "event_type": "entry",
  "event_at": "2026-12-05T18:10:00-06:00",
  "external_event_id": "EVENTO_UNICO_DEL_LECTOR_000123"
}
```

Para la salida, el mismo formato con `event_type: "exit"` y otro `external_event_id`.

**Importante:** esta función es una plantilla de integración; no se puede conectar a todos los torniquetes sin conocer la marca, el software y el formato/API del sistema instalado en cada gimnasio. El proveedor debe poder enviar ambos eventos (entrada y salida) o disponer de un bridge compatible. Si no existe un evento de salida, no se puede calcular una duración real de 30 minutos con fiabilidad.

## 6. Seguridad y límites actuales

- Las tablas multi-gimnasio utilizan Row Level Security (RLS); la pertenencia activa al gimnasio determina el acceso.
- El mes de cada marca de fuerza se asigna con un trigger de base de datos a partir de la zona horaria del gimnasio; el cliente no puede elegirlo.
- El socio no puede insertar asistencias ni aprobar sus propias marcas.
- La función `record_access_event` no está disponible a `anon` ni `authenticated`; solo a `service_role` desde el backend/Edge Function.
- Los buckets `gym-media`, `lift-media` y `profile-media` son privados; la app genera URLs firmadas temporales. Los videos de levantamientos pendientes solo son accesibles para quien los envió y el personal autorizado; al aprobarse, se habilitan para los miembros activos del gimnasio.
- Los perfiles públicos y de miembros respetan su ajuste de visibilidad.
- El consentimiento para la pantalla del gimnasio es independiente del perfil y está desactivado por defecto.
- No se incluyó sistema de pagos, mensajería, moderación automatizada ni app nativa de tiendas.
- El QR rotativo y la pantalla pública conectada en tiempo real quedan para una siguiente iteración.
- Las políticas SQL deben revisarse en un entorno de pruebas antes de operar con datos personales reales.

## 7. Variables y claves

Para el frontend solo se necesitan:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

Solo en Edge Functions/servidor:

- `SUPABASE_SERVICE_ROLE_KEY`

No compartas `.env.local` ni subas claves al repositorio.


## 8. Estado de esta entrega

Esta carpeta contiene el código fuente de una primera versión conectable a Supabase. El archivo `.env.local` incluye el Project URL y la Publishable key proporcionados para este proyecto. No es todavía un servicio publicado ni una base de datos ya creada: para activar cuentas reales se debe ejecutar la migración SQL en el proyecto Supabase, instalar dependencias y arrancar o desplegar la aplicación. La instalación de paquetes no pudo completarse en el entorno de preparación, por lo que la compilación todavía debe verificarse localmente.
