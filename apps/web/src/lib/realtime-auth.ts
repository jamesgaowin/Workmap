import { supabase } from '@/lib/supabase';

/**
 * Ensures the Realtime socket has the current session JWT before joining channels.
 * Without this, the first postgres_changes join can run with only the anon key and RLS will
 * deliver no row events for authenticated policies.
 */
export async function ensureRealtimeAuthFromSession(): Promise<void> {
  await supabase.realtime.setAuth();
}
