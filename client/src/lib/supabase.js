import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://dygolyypleqjogpzhtch.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_KBg_1Wc9Ps-Qy00Y3KuVYA_px9CoPSW';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
