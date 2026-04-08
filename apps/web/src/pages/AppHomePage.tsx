import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { ensureDefaultWorkspace } from '@/lib/auth-helpers';
import { supabase } from '@/lib/supabase';

export function AppHomePage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const { data: { session: s } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!s) {
        navigate('/signin', { replace: true });
        return;
      }
      setSession(s);
      await ensureDefaultWorkspace(s.user.id);
    };

    void load();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!s) {
        setSession(null);
        navigate('/signin', { replace: true });
        return;
      }
      setSession(s);
      void ensureDefaultWorkspace(s.user.id);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate('/signin', { replace: true });
  };

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-100 text-neutral-600">
        Loading…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-12">
      <div className="mx-auto max-w-lg rounded-xl bg-white p-8 shadow-card">
        <h1 className="text-xl font-medium text-neutral-900">Signed in</h1>
        <p className="mt-2 text-sm text-neutral-600">
          {session.user.email ?? session.user.id}
        </p>
        <p className="mt-4 text-sm text-neutral-500">
          Replace this placeholder with your workspace or dashboard.
        </p>
        <button
          type="button"
          onClick={signOut}
          className="mt-6 h-10 rounded bg-neutral-200 px-4 text-sm font-medium text-neutral-800 hover:bg-neutral-300"
        >
          Sign out
        </button>
        <Link to="/signin" className="mt-4 block text-sm text-brand hover:underline">
          Sign-in screen
        </Link>
      </div>
    </div>
  );
}
