# Cómo iniciar GYM SOCIAL en Windows

Esta versión ya contiene la URL de tu proyecto Supabase y la Publishable Key que compartiste. No agregues contraseñas ni claves secretas al archivo `.env.local`.

## 1. Instalar Node.js

Necesitas Node.js 22 o superior y npm. Descárgalo desde el sitio oficial:

https://nodejs.org/en/download/

Después de instalarlo, abre PowerShell y comprueba:

```powershell
node -v
npm -v
```

`node -v` debe mostrar `v22` o una versión superior.

## 2. Extraer el proyecto

1. Descarga el ZIP `GYM_SOCIAL_app_v1_supabase-configured.zip`.
2. Haz clic derecho y selecciona **Extraer todo**.
3. Abre la carpeta extraída `gym-social-app`.
4. Comprueba que dentro estén `package.json`, `.env.local` y la carpeta `app`.

## 3. Abrir PowerShell en la carpeta

En el Explorador de archivos, abre la carpeta `gym-social-app`, haz clic en la barra de dirección, escribe `powershell` y pulsa Enter.

Ejecuta:

```powershell
npm install
```

Cuando termine:

```powershell
npm run dev
```

No cierres esa ventana mientras uses la aplicación.

## 4. Abrir GYM SOCIAL

En Chrome o Edge abre:

http://localhost:3000

## 5. Configurar las URL de autenticación en Supabase

En el Dashboard de Supabase:

1. Abre **Authentication → URL Configuration**.
2. Coloca `http://localhost:3000` como **Site URL** para la prueba local.
3. Agrega `http://localhost:3000/**` en **Redirect URLs**.
4. Guarda los cambios.

Mantén habilitada la confirmación por correo para probar el flujo real de registro. Si Supabase pide confirmar el correo, abre el mensaje recibido y después inicia sesión en la aplicación.

## 6. Crear el primer gimnasio de prueba

1. En GYM SOCIAL selecciona **Crear cuenta** y registra tu correo, nombre y contraseña.
2. Confirma el correo si Supabase lo solicita.
3. Inicia sesión.
4. En la pantalla de incorporación, crea un gimnasio de prueba. Tu cuenta quedará como propietaria.
5. Guarda el código de invitación que aparecerá en Administración. Podrás usarlo con una segunda cuenta para probar la experiencia de socio.

## 7. Detener la aplicación

En PowerShell pulsa `Ctrl + C`.

## Si aparece un error

- `npm` no se reconoce: Node.js no está instalado correctamente; cierra y vuelve a abrir PowerShell después de instalarlo.
- Error de conexión o URL: confirma que `.env.local` exista dentro de `gym-social-app`.
- Error de inicio de sesión/redirección: revisa **Authentication → URL Configuration**.
- Error de permisos/tablas: no vuelvas a ejecutar SQL a ciegas; copia el mensaje exacto del error para revisar qué política o tabla lo provoca.

## Estado y límites

La aplicación usa Supabase Auth, tablas y almacenamiento configurados en el proyecto. El registro automático de asistencia requiere integrar el software/lector del torniquete del gimnasio con la Edge Function `access-event`; no se activa por sí solo al iniciar la aplicación. La pantalla pública de QR en tiempo real y el despliegue público son pasos posteriores.
