GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sites, public.snapshots, public.postings, public.run_log TO service_role;