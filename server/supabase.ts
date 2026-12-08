// server/supabase.ts
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseServiceKey) {
  console.warn('⚠️ Supabase credentials missing. Running with in-memory/mock fallback.');
}

function createMockSupabaseClient(): any {
  const chain: any = new Proxy(() => chain, {
    get(_t, prop) {
      if (prop === 'then') return (resolve: any) => resolve({ data: null, error: { message: 'Supabase not configured' } });
      if (prop === 'auth') {
        return {
          getUser: async () => ({ data: { user: null }, error: null }),
          admin: {
            listUsers: async () => ({ data: { users: [] }, error: null }),
            getUserById: async () => ({ data: { user: null }, error: null }),
            updateUserById: async () => ({ data: { user: null }, error: null }),
          },
        };
      }
      return chain;
    },
  });
  return chain;
}

// This is the SERVER-ONLY admin client - NEVER expose to client!
export const supabaseAdmin: any = (supabaseUrl && supabaseServiceKey)
  ? createClient(
      supabaseUrl,
      supabaseServiceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    )
  : createMockSupabaseClient();

// Also export a regular client for server-side if needed
export const supabase: any = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey)
  : createMockSupabaseClient();

// ─── Helper Functions ──────────────────────────────────────

export async function checkEmailExists(email: string): Promise<{ exists: boolean; error?: string }> {
  if (!supabaseUrl || !supabaseServiceKey) {
    return { exists: false };
  }
  try {
    // Check database first
    const { data: dbUser } = await supabaseAdmin
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (dbUser) {
      return { exists: true };
    }

    // Use listUsers and filter
    let page = 1;
    const perPage = 1000;
    while (true) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
      if (error) {
        console.error('Error checking email:', error);
        return { exists: false, error: error.message };
      }
      
      const userFound = data.users.some((u: any) => u.email?.toLowerCase() === email.toLowerCase());
      if (userFound) return { exists: true };
      
      if (data.users.length < perPage) break;
      page++;
    }
    
    return { exists: false };
  } catch (error: any) {
    console.error('Error checking email existence:', error);
    return { exists: false, error: error.message };
  }
}