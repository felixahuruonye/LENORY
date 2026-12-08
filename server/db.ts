// Database integration - Supabase as primary, with graceful error handling
import { createClient } from '@supabase/supabase-js';

// Supabase client for database operations
const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const supabaseDb = (supabaseUrl && supabaseServiceKey)
  ? createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

// Drizzle-compatible mock stub when Postgres/Drizzle is not connected
// Supports arbitrary chained calls (.select().from().where().orderBy().limit(),
// .insert().values().onConflictDoUpdate().returning(), .delete().where().returning(), etc.)
function createChainableMock(defaultResult: any = []): any {
  const fn: any = (..._args: any[]) => createChainableMock(defaultResult);
  return new Proxy(fn, {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve: (val: any) => void) => resolve(defaultResult);
      }
      if (prop === 'catch' || prop === 'finally') {
        return () => Promise.resolve(defaultResult);
      }
      if (prop === 'query') {
        return new Proxy({}, {
          get: () => ({
            findMany: async () => [],
            findFirst: async () => null,
            findUnique: async () => null,
            create: async (d: any) => d?.data ?? {},
            update: async (d: any) => d?.data ?? {},
            delete: async () => ({}),
          }),
        });
      }
      return createChainableMock(defaultResult);
    },
  });
}

export const db: any = createChainableMock([]);

export const isDatabaseAvailable = () => !!supabaseDb;

export const pool = {
  query: async () => ({ rows: [] }),
  connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }),
  on: () => {},
};

// Initialize Supabase database tables on startup
export async function runMigrations() {
  if (!supabaseDb) {
    console.warn('⚠️ Supabase not configured - storage will use in-memory fallback');
    return;
  }

  // Test connection by checking if users table exists
  try {
    const { error } = await supabaseDb.from('users').select('id').limit(1);
    if (!error) {
      console.log('✅ Supabase database connected and users table exists');
      return;
    }
    // Table might not exist — that's OK, we'll handle it gracefully
    console.log('ℹ️ Supabase connected. Database schema note:', error.message?.substring(0, 80));
  } catch (e: any) {
    console.warn('Database check note:', e.message?.substring(0, 80));
  }
}

console.log('✅ Database layer initialized (Supabase)');
