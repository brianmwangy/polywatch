-- Supabase's security advisor (function_search_path_mutable): pin the trigger
-- function's search_path so a role can't shadow names it resolves.
alter function public.forecasts_insert_only() set search_path = '';
