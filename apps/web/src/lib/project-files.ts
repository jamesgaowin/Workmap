import { supabase } from '@/lib/supabase';

export const AIMLINK_FILES_BUCKET = 'aimlink-files';

export function buildStorageObjectPath(workspaceId: string, originalName: string): string {
  const safe = originalName.replace(/[^\w.\- ]/g, '_').slice(0, 180);
  return `${workspaceId}/${crypto.randomUUID()}_${safe}`;
}

export async function uploadProjectFile(params: {
  workspaceId: string;
  projectId: string;
  file: File;
  caption: string | null;
  userId: string;
}): Promise<{ linkId: string; assetId: string; objectPath: string }> {
  const objectPath = buildStorageObjectPath(params.workspaceId, params.file.name);
  const { error: upErr } = await supabase.storage
    .from(AIMLINK_FILES_BUCKET)
    .upload(objectPath, params.file, {
      contentType: params.file.type || undefined,
      upsert: false,
    });
  if (upErr) throw upErr;

  const { data: asset, error: aErr } = await supabase
    .from('uploaded_assets')
    .insert({
      workspace_id: params.workspaceId,
      bucket_name: AIMLINK_FILES_BUCKET,
      object_path: objectPath,
      original_filename: params.file.name,
      content_type: params.file.type || null,
      byte_length: params.file.size,
      uploaded_by_user_id: params.userId,
    })
    .select('id')
    .single();
  if (aErr || !asset) throw aErr ?? new Error('Failed to save file metadata.');

  const { data: link, error: lErr } = await supabase
    .from('project_asset_links')
    .insert({
      workspace_id: params.workspaceId,
      project_id: params.projectId,
      asset_id: asset.id,
      caption: params.caption,
      linked_by_user_id: params.userId,
    })
    .select('id')
    .single();
  if (lErr || !link) throw lErr ?? new Error('Failed to link file to project.');

  return { linkId: link.id, assetId: asset.id, objectPath };
}

export async function getAssetSignedUrl(objectPath: string, expiresSec = 3600): Promise<string> {
  const { data, error } = await supabase.storage
    .from(AIMLINK_FILES_BUCKET)
    .createSignedUrl(objectPath, expiresSec);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not create download link.');
  return data.signedUrl;
}
