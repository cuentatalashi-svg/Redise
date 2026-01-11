# Guía de Configuración de Supabase

## Paso 1: Crear Proyecto en Supabase

1. Ve a [https://supabase.com](https://supabase.com)
2. Haz clic en "Start your project"
3. Inicia sesión o crea una cuenta
4. Haz clic en "New Project"
5. Completa los datos:
   - **Name:** ctrl-paqueteria (o el nombre que prefieras)
   - **Database Password:** Elige una contraseña segura (guárdala)
   - **Region:** Selecciona la más cercana a tu ubicación
   - **Pricing Plan:** Free (o el plan que prefieras)
6. Haz clic en "Create new project"
7. Espera 1-2 minutos mientras se crea el proyecto

## Paso 2: Ejecutar el Schema SQL

1. En tu proyecto de Supabase, ve a **SQL Editor** (icono de base de datos en el menú lateral)
2. Haz clic en "+ New query"
3. Copia TODO el contenido del archivo `supabase-schema.sql`
4. Pégalo en el editor SQL
5. Haz clic en "Run" (o presiona Ctrl+Enter)
6. Verifica que aparezca "Success. No rows returned" (es normal)
7. Ve a **Table Editor** para verificar que se crearon las tablas:
   - organizaciones
   - profiles
   - domicilios
   - paquetes
   - historial

## Paso 3: Obtener Credenciales

1. Ve a **Settings** > **API** (icono de engranaje en el menú lateral)
2. En la sección "Project API keys", copia:
   - **Project URL** (ejemplo: `https://xxxxx.supabase.co`)
   - **anon public** key (es una clave larga que empieza con "eyJ...")

## Paso 4: Configurar la Aplicación

1. Abre el archivo `supabase-config.js`
2. Reemplaza los valores:
   ```javascript
   const SUPABASE_CONFIG = {
     url: 'TU_PROJECT_URL_AQUI',  // Pega el Project URL
     anonKey: 'TU_ANON_KEY_AQUI',  // Pega el anon public key
     // ... resto de la configuración
   };
   ```
3. Guarda el archivo

## Paso 5: Crear el Primer Admin

### Opción A: Desde Supabase Dashboard (Recomendado)

1. Ve a **Authentication** > **Users** en Supabase
2. Haz clic en "Add user" > "Create new user"
3. Completa:
   - **Email:** admin@tuorganizacion.com
   - **Password:** (elige una contraseña segura)
   - **Auto Confirm User:** ✅ (marcar)
4. Haz clic en "Create user"

5. Ahora crea la organización y el perfil:
   - Ve a **SQL Editor**
   - Ejecuta este SQL (reemplaza los valores):
   
   ```sql
   -- 1. Crear organización
   INSERT INTO organizaciones (nombre, direccion, email)
   VALUES ('Nombre de tu Organización', 'Dirección', 'email@org.com')
   RETURNING id;
   
   -- 2. Copiar el ID que devuelve y usarlo aquí
   -- Reemplaza USER_ID con el ID del usuario que creaste
   -- Reemplaza ORG_ID con el ID de la organización
   UPDATE profiles 
   SET organizacion_id = 'ORG_ID_AQUI',
       rol = 'admin',
       nombre = 'Nombre del Admin'
   WHERE id = 'USER_ID_AQUI';
   ```

### Opción B: Desde la Aplicación (Después de configurar)

1. Abre `index.html` en tu navegador
2. Haz clic en "Registrarse"
3. Completa el formulario
4. El primer usuario será admin automáticamente

## Paso 6: Verificar la Instalación

1. Abre la aplicación en tu navegador
2. Inicia sesión con el admin que creaste
3. Abre la consola del navegador (F12)
4. Deberías ver:
   ```
   ✅ Supabase client initialized
   🔄 HybridStorage initialized - Offline-first mode
   ```
5. Crea un paquete de prueba
6. Verifica en Supabase Dashboard > Table Editor > paquetes que aparezca

## Paso 7: Agregar Guardias

1. Inicia sesión como admin
2. Ve a la sección "Admin"
3. Usa el código de registro para crear guardias
4. Los guardias verán los mismos paquetes que el admin (misma organización)

## Solución de Problemas

### Error: "Supabase library not loaded"
- Verifica que el CDN de Supabase esté en `index.html` y `main.html`
- Debe estar ANTES de `supabase-config.js`

### Error: "Invalid API key"
- Verifica que copiaste correctamente el anon key
- Asegúrate de no tener espacios extras

### Error: "Row Level Security"
- Verifica que el usuario tenga `organizacion_id` en su perfil
- Ejecuta: `SELECT * FROM profiles WHERE id = auth.uid();` en SQL Editor

### Los datos no se sincronizan
- Abre la consola del navegador (F12)
- Ejecuta: `hybridStorage.syncAll()`
- Revisa los mensajes de error

## Comandos Útiles para Debugging

En la consola del navegador:

```javascript
// Ver estado de sincronización
hybridStorage.getSyncStatus()

// Forzar sincronización
hybridStorage.syncAll()

// Ver cola de sincronización
hybridStorage.syncQueue

// Ver usuario actual
hybridStorage.getCurrentUser()
```

## Notas Importantes

- ⚠️ **Guarda tu Database Password** - La necesitarás para acceder a la base de datos
- 🔒 **No compartas tu anon key públicamente** - Aunque es "pública", no la subas a repositorios públicos
- 💾 **Backup automático** - Supabase hace backups diarios automáticos
- 📊 **Límites del plan gratuito:**
  - 500 MB de base de datos
  - 1 GB de almacenamiento de archivos
  - 2 GB de transferencia mensual
  - 50,000 usuarios activos mensuales

## Próximos Pasos

Una vez configurado:
1. Prueba crear paquetes offline y online
2. Verifica que se sincronicen correctamente
3. Prueba con múltiples dispositivos
4. Configura notificaciones (opcional)
