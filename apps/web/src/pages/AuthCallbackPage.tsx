import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { navigateToPostAuthLanding } from '@/lib/workspace-gate';
import { supabase } from '@/lib/supabase';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const finish = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const qpError = params.get('error_description') ?? params.get('error')
          ?? hashParams.get('error_description') ?? hashParams.get('error');
        const redirectTo = params.get('redirect');
        const emailHint = params.get('email') ?? hashParams.get('email');
        if (qpError) {
          const msg = decodeURIComponent(qpError.replace(/\+/g, ' '));
          // Already-verified / reused invite links → sign-in (not register), prefill email when present.
          const q = new URLSearchParams();
          if (emailHint) q.set('email', emailHint);
          if (redirectTo) q.set('redirect', redirectTo);
          const qs = q.toString();
          navigate(`/signin${qs ? `?${qs}` : ''}`, { replace: true });
          setError(msg);
          return;
        }

        // PKCE: `createBrowserClient` uses `detectSessionInUrl`. The client's `initialize()` path
        // (`_getSessionFromURL`) already calls `_exchangeCodeForSession` and clears the verifier cookie.
        // Calling `exchangeCodeForSession` here runs *after* that completes (see auth-js: exchange awaits
        // `initializePromise`) → second exchange → "PKCE code verifier not found". So we only initialize + getSession.
        const { error: initError } = await supabase.auth.initialize();
        if (cancelled) return;
        if (initError) {
          setError(initError.message);
          return;
        }

        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (cancelled) return;
        if (sessionError) {
          setError(sessionError.message);
          return;
        }
        if (session?.user?.id) {
          window.history.replaceState({}, '', `${window.location.pathname}`);
          await navigateToPostAuthLanding(navigate, session.user.id, { redirectTo });
          if (cancelled) return;
          return;
        }
        const wait = await new Promise<boolean>((resolve) => {
          const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
            if (s) {
              sub.subscription.unsubscribe();
              resolve(true);
            }
          });
          setTimeout(() => {
            sub.subscription.unsubscribe();
            resolve(false);
          }, 4000);
        });
        if (cancelled) return;
        if (wait) {
          const { data: { session: s2 } } = await supabase.auth.getSession();
          if (cancelled) return;
          if (!s2) {
            setError('Could not complete sign-in. Try again from the sign-in page.');
            return;
          }
          window.history.replaceState({}, '', `${window.location.pathname}`);
          await navigateToPostAuthLanding(navigate, s2.user.id, { redirectTo });
          if (cancelled) return;
          return;
        }
        setError('Could not complete sign-in. Try again from the sign-in page.');
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Sign-in failed.');
        }
      }
    };

    void finish();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  if (error) {
    const email = new URLSearchParams(window.location.search).get('email')
      ?? new URLSearchParams(window.location.hash.replace(/^#/, '')).get('email');
    const signInHref = email ? `/signin?email=${encodeURIComponent(email)}` : '/signin';
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-neutral-100 px-4">
        <p className="max-w-md text-center text-sm text-red-600">{error}</p>
        <a href={signInHref} className="text-sm font-medium text-brand hover:underline">
          Back to sign in
        </a>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-100 text-sm text-neutral-600">
      Completing sign-in…
    </div>
  );
}
