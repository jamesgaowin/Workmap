-- App boot and onboarding read/write `user_profiles.preferences` (JSON).
-- The column was referenced in the web app before this migration existed.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.user_profiles.preferences IS
  'Per-user JSON preferences (e.g. v2 onboarding completion).';
