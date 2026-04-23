-- Add user_profiles.email for UI surfaces that must show account email (e.g. mention picker).
-- Keep full_name editable by users; email is synced from auth.users.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS email text;

UPDATE public.user_profiles p
SET email = u.email
FROM auth.users u
WHERE u.id = p.id
  AND (p.email IS NULL OR p.email IS DISTINCT FROM u.email);

CREATE OR REPLACE FUNCTION public.after_auth_user_ensure_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name',
      split_part(COALESCE(NEW.email, 'user'), '@', 1)
    ),
    NEW.email
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email
  WHERE public.user_profiles.email IS DISTINCT FROM EXCLUDED.email;
  RETURN NEW;
END;
$$;

COMMENT ON COLUMN public.user_profiles.email IS
  'Auth account email (from auth.users) for member identity display and account-related UI.';
