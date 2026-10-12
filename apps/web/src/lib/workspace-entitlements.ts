import { supabase } from '@/lib/supabase';

export type WorkspaceEntitlements = {
  ok: boolean;
  code?: string;
  active_subscription?: { order_id: string; sku_code: string } | null;
  members?: { used: number; pending: number; limit: number };
  projects?: { used: number; limit: number };
  workmap_ai?: {
    enabled: boolean;
    included_per_month: number;
    used_this_month: number;
    credits_balance: number;
  };
};

export async function fetchWorkspaceEntitlements(
  workspaceId: string,
): Promise<WorkspaceEntitlements | null> {
  const { data, error } = await supabase.schema('crm').rpc('get_workspace_entitlements', {
    p_workspace_id: workspaceId,
  });
  if (error) {
    console.warn('[workspace-entitlements]', error.message);
    return null;
  }
  return (data ?? null) as WorkspaceEntitlements | null;
}

export function describeEntitlementError(code: string | undefined): string {
  switch (code) {
    case 'SUBSCRIPTION_REQUIRED':
      return 'An active workspace subscription is required.';
    case 'MEMBER_LIMIT':
      return 'This workspace has reached its member limit.';
    case 'PROJECT_LIMIT':
      return 'This workspace has reached its project limit.';
    case 'WORKMAP_AI_DISABLED':
      return 'Work Map AI is not included in the current plan.';
    case 'WORKMAP_AI_QUOTA':
      return 'Work Map AI quota is exhausted for this billing period.';
    default:
      return 'This action is not allowed by the current plan.';
  }
}
