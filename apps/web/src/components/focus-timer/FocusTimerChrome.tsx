import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { FocusTimerPanel } from '@/components/focus-timer/FocusTimerPanel';
import { useFocusTimer } from '@/context/FocusTimerContext';

export function FocusTimerChrome() {
  const { state, pipHost } = useFocusTimer();
  const { pathname } = useLocation();
  const onTodo = pathname.startsWith('/app/todo');
  const floating = Boolean(pipHost) || state.placement === 'desktop';
  const hidden = state.placement === 'hidden';
  const showDockedMini = !hidden && !floating && (state.placement === 'button' || !onTodo);

  return (
    <>
      {pipHost ? createPortal(<FocusTimerPanel variant="pip" />, pipHost) : null}
      {showDockedMini ? (
        <aside className="aimlink-focus-dock" aria-label="Focus timer">
          <FocusTimerPanel variant="dock" pinnedMini />
        </aside>
      ) : null}
    </>
  );
}
