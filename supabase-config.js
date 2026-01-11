// ===== CONFIGURACIÓN DE SUPABASE =====
// Reemplaza estos valores con los de tu proyecto de Supabase
// Los puedes obtener en: https://app.supabase.com/project/_/settings/api

const SUPABASE_CONFIG = {
    url: 'https://ipbztszfzuxbyrjzawqx.supabase.co', // Ejemplo: https://xxxxx.supabase.co
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlwYnp0c3pmenV4Ynlyanphd3F4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjgxNTY3OTgsImV4cCI6MjA4MzczMjc5OH0.TMYpqdhDcZ0FCFWNsXpOykJAflxqJslvHTH5U2PZW44', // Tu clave pública anon/public
    options: {
        auth: {
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true,
            storage: window.localStorage,
            storageKey: 'ctrl-paqueteria-auth'
        },
        realtime: {
            params: {
                eventsPerSecond: 10
            }
        },
        db: {
            schema: 'public'
        },
        global: {
            headers: {
                'x-application-name': 'ctrl-paqueteria'
            }
        }
    }
};

// Inicializar cliente de Supabase
let supabase = null;

function initSupabase() {
    if (typeof supabase === 'undefined' || !supabase.createClient) {
        console.error('Supabase library not loaded. Make sure to include the Supabase CDN script.');
        return null;
    }

    try {
        supabase = supabase.createClient(
            SUPABASE_CONFIG.url,
            SUPABASE_CONFIG.anonKey,
            SUPABASE_CONFIG.options
        );

        console.log('✅ Supabase client initialized');
        return supabase;
    } catch (error) {
        console.error('❌ Error initializing Supabase:', error);
        return null;
    }
}

// Auto-inicializar cuando se carga el script
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSupabase);
} else {
    initSupabase();
}
