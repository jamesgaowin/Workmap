import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type TaskDrawerContextValue = {
  openTaskId: string | null;
  openTask: (taskId: string | null) => void;
};

const TaskDrawerContext = createContext<TaskDrawerContextValue | null>(null);

export function TaskDrawerProvider({ children }: { children: ReactNode }) {
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);

  const openTask = useCallback((taskId: string | null) => {
    setOpenTaskId(taskId);
  }, []);

  const value = useMemo(() => ({ openTaskId, openTask }), [openTaskId, openTask]);

  return <TaskDrawerContext.Provider value={value}>{children}</TaskDrawerContext.Provider>;
}

export function useTaskDrawer(): TaskDrawerContextValue {
  const ctx = useContext(TaskDrawerContext);
  if (!ctx) throw new Error('useTaskDrawer must be used within TaskDrawerProvider');
  return ctx;
}
