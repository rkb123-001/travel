import { sb, supabaseApi } from './apiSupabase.js';
import { localApi } from './apiLocal.js';

// With no Supabase keys the app runs in demo mode (data stays in this browser only).
export const demoMode = !sb;
export const api = demoMode ? localApi : supabaseApi;
