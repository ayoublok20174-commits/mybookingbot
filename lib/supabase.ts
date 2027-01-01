import { createClient } from '@supabase/supabase-js';
// Publishable/anon key: safe in the browser. Row Level Security protects data.
// Override per-environment with NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://xxtuzxhgtnztylnmknnw.supabase.co';
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh4dHV6eGhndG56dHlsbm1rbm53Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg3NjgyNzAsImV4cCI6MjExNDM0NDI3MH0.FOBNjS1ePAqJGrfTYoPA1WkXLQ49Z0YgZERaXQy5wnU';
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
