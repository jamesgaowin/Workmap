import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type TaskDrawerContextValue = {
  openTaskId: string | null;
  /** Closing the drawer restores focus to the element that was focused when the drawer opened (PD-171). */
  openTask: (taskId: string | null) => void;
};

const TaskDrawerContext = createContext<TaskDrawerContextValue | null>(null);

export function TaskDrawerProvider({ children }: { children: ReactNode }) {
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openTask = useCallback((taskId: string | null) => {
    if (taskId === null) {
      const el = returnFocusRef.current;
      returnFocusRef.current = null;
      setOpenTaskId(null);
      queueMicrotask(() => {
        if (el && document.body.contains(el)) {
          try {
            el.focus({ preventScroll: true });
          } catch {
            /* detached or not focusable */
          }
        }
      });
      return;
    }

    setOpenTaskId((prev) => {
      if (!prev) {
        const ae = document.activeElement;
        returnFocusRef.current = ae instanceof HTMLElement ? ae : null;
      }
      return taskId;
    });
  }, []);

  const value = useMemo(() => ({ openTaskId, openTask }), [openTaskId, openTask]);

  return <TaskDrawerContext.Provider value={value}>{children}</TaskDrawerContext.Provider>;
}

export function useTaskDrawer(): TaskDrawerContextValue {
  const ctx = useContext(TaskDrawerContext);
  if (!ctx) throw new Error('useTaskDrawer must be used within TaskDrawerProvider');
  return ctx;
}
