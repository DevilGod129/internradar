-- Run after 001_init.sql. Gives the server-side service role access; anon and authenticated roles get nothing.

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sites, public.snapshots, public.postings, public.run_log TO service_role;