// Connection to Supabase (cloud accounts + database).
// If the keys are missing from .env.local, `supabase` is null and the app
// falls back to saving everything in this browser (localStorage).
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

export const supabase = url && key ? createClient(url, key) : null;

/** True when accounts and tasks live in the cloud. */
export const isCloud = supabase !== null;
