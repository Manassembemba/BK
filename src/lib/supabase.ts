import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://hskuuvuibtartgkaqqyc.supabase.co'
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhza3V1dnVpYnRhcnRna2FxcXljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MDA2NTAsImV4cCI6MjEwNTk3NjY1MH0.WXEoCHAKWN1LY1lgcNiQQcVAJTWU-LX7BzY8k4Z-Gf8'

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  db: { schema: 'gestappart' },
})

// Même instance pour éviter les conflits de session GoTrueClient
export const supabaseAuth = supabase

// Client isolé sans persistance pour la création de comptes par l'admin
export function createIsolatedAuthClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}
