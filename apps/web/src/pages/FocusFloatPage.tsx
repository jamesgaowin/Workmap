import { useEffect, useState } from 'react';
import { FocusTimerPanel } from '@/components/focus-timer/FocusTimerPanel';
import { FocusTimerProvider } from '@/context/FocusTimerContext';
import { postFocusWire } from '@/lib/focus-timer-bus';
import { supabase } from '@/lib/supabase';

export function FocusFloatPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('aimlink-focus-standalone');
    return () => document.documentElement.classList.remove('aimlink-focus-standalone');
  }, []);

  useEffect(() => {
    const onHide = () => postFocusWire({ kind: 'float-closed' });
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  if (!ready) return null;
  if (!userId) {
    return (
      <p className="aimlink-focus-float-page" style={{ padding: 24 }}>
        Sign in from the main window, then open the timer again.
      </p>
    );
  }

  return (
    <FocusTimerProvider role="float" userId={userId}>
      <div className="aimlink-focus-float-page">
        <FocusTimerPanel variant="float" />
      </div>
    </FocusTimerProvider>
  );
}
