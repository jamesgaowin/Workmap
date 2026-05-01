import { createContext, useContext, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { V2FeatureNav } from '@/lib/workspace-preferences';

export type WorkspaceSummary = {
  id: string;
  name: string;
};

export type WorkspaceContextValue = {
  session: Session;
  workspaceId: string;
  workspaces: WorkspaceSummary[];
  featureNav: V2FeatureNav;
  /** When false, Work Map AI (third-party model) is disabled for all members. */
  workMapAiEnabled: boolean;
  userPreferences: Record<string, unknown> | null;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  refreshWorkspaceFlags: () => Promise<void>;
  refreshUserPreferences: () => Promise<void>;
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
