import { supabase } from '@/lib/supabase';

/**
 * Supabase email OTP length for **`verifyOtp`** (`type: 'email'`) after stripping non-digits.
 * Dashboard **Authentication → Emails** may use 6 or 8 (etc.); keep this in sync with your project.
 */
export const SIGNUP_EMAIL_OTP_LENGTH = 8;

/** Append status/code when GoTrue returns a generic message (e.g. SMTP / quota issues). */
export function describeAuthError(
  err: { message?: string; status?: number; code?: string } | Error | null | undefined,
): string {
  if (err == null) return 'Request failed.';
  const e = err as { message?: string; status?: number; code?: string };
  const msg = String(e.message ?? '').trim() || 'Request failed.';
  const code = String(e.code ?? '').trim();
  const st = e.status;
  if (code) return `${msg} (${code})`;
  if (st != null && st > 0) return `${msg} (HTTP ${st})`;
  return msg;
}

export function authCallbackUrl(): string {
  return `${window.location.origin}/auth/callback`;
}

export function resetPasswordUrl(): string {
  return `${window.location.origin}/auth/reset-password`;
}

export async function resendSignupConfirmation(email: string): Promise<{ error: Error | null }> {
  const trimmed = email.trim();
  if (!trimmed) return { error: new Error('Email is required.') };
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: trimmed,
    options: { emailRedirectTo: authCallbackUrl() },
  });
  return { error: error ? new Error(describeAuthError(error)) : null };
}

/**
 * Confirms signup when the project uses **email OTP** (template `{{ .Token }}`) instead of (or in addition to) a confirmation link.
 * Expected digit count: **`SIGNUP_EMAIL_OTP_LENGTH`** (must match Supabase Auth email OTP settings).
 * @see https://supabase.com/docs/reference/javascript/auth-verifyotp
 */
export async function verifySignupEmailOtp(
  email: string,
  token: string,
): Promise<{ error: Error | null; userId: string | null }> {
  const trimmed = email.trim();
  const digits = token.replace(/\D/g, '');
  if (!trimmed) return { error: new Error('Email is required.'), userId: null };
  if (digits.length !== SIGNUP_EMAIL_OTP_LENGTH) {
    return {
      error: new Error(`Enter the ${SIGNUP_EMAIL_OTP_LENGTH}-digit code from your email.`),
      userId: null,
    };
  }
  const { data, error } = await supabase.auth.verifyOtp({
    email: trimmed,
    token: digits,
    type: 'email',
  });
  if (error) return { error: new Error(describeAuthError(error)), userId: null };
  const uid = data.session?.user?.id ?? data.user?.id ?? null;
  return { error: null, userId: uid };
}
