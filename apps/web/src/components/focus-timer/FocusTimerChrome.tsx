import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { FocusTimerPanel } from '@/components/focus-timer/FocusTimerPanel';
import { useFocusTimer } from '@/context/FocusTimerContext';
import { formatClock, sessionElapsedMs } from '@/lib/focus-timer-model';

export function FocusTimerChrome() {
  const { state, pipHost, dock } = useFocusTimer();
  const { pathname } = useLocation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.status === 'idle') return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [state.status]);
  const onTodo = pathname.startsWith('/app/todo');
  const elapsed = formatClock(sessionElapsedMs(state, now));
  const showFab = !pipHost && state.placement !== 'desktop' && (state.placement === 'button' || !onTodo);

  return (
    <>
      {pipHost ? createPortal(<FocusTimerPanel variant="pip" />, pipHost) : null}
      {showFab ? (
        <button type="button" className="aimlink-focus-fab" onClick={dock}>
          <strong>{state.status === 'idle' ? `${String(state.workMinutes).padStart(2, '0')}:00` : elapsed}</strong>
          <span>Focus</span>
        </button>
      ) : null}
    </>
  );
}
