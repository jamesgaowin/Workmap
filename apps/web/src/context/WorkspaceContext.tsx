import { createContext, useContext, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

export type WorkspaceSummary = {
  id: string;
  name: string;
};

export type WorkspaceContextValue = {
  session: Session;
  workspaceId: string;
  workspaces: WorkspaceSummary[];
  switchWorkspace: (workspaceId: string) => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  value,
  children,
}: {
  value: WorkspaceContextValue;
  children: ReactNode;
}) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
