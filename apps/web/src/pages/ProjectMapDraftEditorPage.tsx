import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Card, Collapse, Input, Space, Spin, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import {
  applyRowTitleToDocumentTitle,
  documentFromOutlineAndTitle,
  parseMindMapDocument,
  treeToText,
} from '@/lib/mind-map-document';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

const { Text, Paragraph } = Typography;

type DraftRow = {
  id: string;
  title: string;
  updated_at: string;
  published_project_id: string | null;
  mind_map_document: unknown;
  process_map_document: unknown;
};

export function ProjectMapDraftEditorPage() {
  const { draftId } = useParams<{ draftId: string }>();
  const navigate = useNavigate();
  const { workspaceId, session } = useWorkspace();

  const [loading, setLoading] = useState(true);
  const [row, setRow] = useState<DraftRow | null>(null);
  const [title, setTitle] = useState('');
  const [outline, setOutline] = useState('');
  const [processJson, setProcessJson] = useState('{}');
  const [baseline, setBaseline] = useState<{ title: string; outline: string; processJson: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const dirty = useMemo(() => {
    if (!baseline) return false;
    return (
      title.trim() !== baseline.title.trim() ||
      outline !== baseline.outline ||
      processJson !== baseline.processJson
    );
  }, [title, outline, processJson, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const fn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, [dirty]);

  const load = useCallback(async () => {
    if (!draftId || !workspaceId) {
      setLoading(false);
      setRow(null);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('workspace_project_maps')
      .select('id, title, updated_at, published_project_id, mind_map_document, process_map_document')
      .eq('id', draftId)
      .eq('workspace_id', workspaceId)
      .is('published_project_id', null)
      .maybeSingle();
    setLoading(false);
    if (error) {
      message.error(toErrorMessage(error, 'Could not load draft.'));
      setRow(null);
      return;
    }
    if (!data) {
      message.warning('Draft not found or already published.');
      setRow(null);
      return;
    }
    const r = data as DraftRow;
    setRow(r);
    const t = r.title?.trim() || 'Untitled draft';
    setTitle(t);
    const doc = applyRowTitleToDocumentTitle(parseMindMapDocument(r.mind_map_document, t), t);
    const o = treeToText(doc.tree);
    setOutline(o);
    const pj = JSON.stringify(r.process_map_document ?? {}, null, 2);
    setProcessJson(pj);
    setBaseline({ title: t, outline: o, processJson: pj });
  }, [draftId, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const goBack = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    navigate('/app/project-map');
  };

  const save = async () => {
    if (!row || !draftId) return;
    let proc: unknown = {};
    try {
      proc = processJson.trim() ? JSON.parse(processJson) : {};
    } catch {
      message.error('Process map must be valid JSON.');
      return;
    }
    const mindDoc = documentFromOutlineAndTitle(outline, title);
    const rowTitle = title.trim() || 'Untitled draft';
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('workspace_project_maps')
        .update({
          title: rowTitle,
          mind_map_document: mindDoc,
          process_map_document: proc as object,
        })
        .eq('id', draftId)
        .eq('workspace_id', workspaceId)
        .is('published_project_id', null)
        .select('id, title, updated_at, published_project_id, mind_map_document, process_map_document')
        .single();
      if (error) throw error;
      message.success('Saved.');
      const r = data as DraftRow;
      setRow(r);
      const t = r.title?.trim() || 'Untitled draft';
      setTitle(t);
      const doc = applyRowTitleToDocumentTitle(parseMindMapDocument(r.mind_map_document, t), t);
      const o = treeToText(doc.tree);
      setOutline(o);
      const pj = JSON.stringify(r.process_map_document ?? {}, null, 2);
      setProcessJson(pj);
      setBaseline({ title: t, outline: o, processJson: pj });
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    if (!baseline) return;
    setTitle(baseline.title);
    setOutline(baseline.outline);
    setProcessJson(baseline.processJson);
    message.info('Reverted local edits.');
  };

  const publish = async () => {
    if (!row || !draftId) return;
    if (dirty) {
      message.warning('Save your changes before publishing.');
      return;
    }
    setPublishing(true);
    try {
      const rowTitle = row.title?.trim() || 'New project';
      const projectId = await createProjectWithBlueprint({
        workspaceId,
        title: rowTitle,
        summary: 'Published from Work Map draft.',
        createdByUserId: session.user.id,
      });
      const { error } = await supabase
        .from('workspace_project_maps')
        .update({ published_project_id: projectId })
        .eq('id', draftId)
        .eq('workspace_id', workspaceId)
        .is('published_project_id', null);
      if (error) throw error;
      message.success('Project created from draft.');
      navigate(`/app/projects/${projectId}`);
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not publish.'));
    } finally {
      setPublishing(false);
    }
  };

  if (loading) {
    return (
      <div className="aimlink-web-page aimlink-project-map-draft-editor">
        <Spin />
      </div>
    );
  }

  if (!row) {
    return (
      <div className="aimlink-web-page aimlink-project-map-draft-editor">
        <Button type="link" onClick={() => navigate('/app/project-map')} icon={<ArrowLeftOutlined />}>
          Back to Work Map
        </Button>
        <Paragraph type="secondary">This draft is missing or no longer editable.</Paragraph>
      </div>
    );
  }

  return (
    <div className="aimlink-web-page aimlink-project-map-draft-editor">
      <div className="aimlink-web-card-section mb-4">
        <Space>
          <Button type="link" onClick={goBack} icon={<ArrowLeftOutlined />}>
            Work Map
          </Button>
          {dirty ? <Text type="warning">Unsaved changes</Text> : <Text type="success">All changes saved</Text>}
        </Space>
        <h1 className="mt-2 mb-1 text-xl font-semibold">Edit draft map</h1>
        <Text type="secondary">
          Data model: <code>workspace_project_maps</code> — <code>mind_map_document</code> holds a versioned tree (same
          node shape as the Work Map canvas editor export). The outline below uses four spaces per indent level for
          nesting (same Text mode rules as the mind map editor).
        </Text>
      </div>

      <Card title="Draft" bordered={false} className="aimlink-web-card-section">
        <Space direction="vertical" className="w-full" size="middle">
          <div>
            <Text type="secondary">Title (also the root line of the mind map)</Text>
            <Input className="mt-1" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={500} />
          </div>
          <div>
            <Text type="secondary">Outline</Text>
            <Input.TextArea
              className="mt-1 font-mono text-sm"
              rows={14}
              value={outline}
              onChange={(e) => setOutline(e.target.value)}
              placeholder="First line = root title. Each four leading spaces = one level deeper."
            />
          </div>
          <Collapse ghost>
            <Collapse.Panel header="Advanced: process map (JSON)" key="proc">
              <Input.TextArea
                className="font-mono text-xs"
                rows={6}
                value={processJson}
                onChange={(e) => setProcessJson(e.target.value)}
              />
            </Collapse.Panel>
          </Collapse>
          <Space wrap>
            <Button type="primary" loading={saving} onClick={() => void save()} disabled={!dirty}>
              Save
            </Button>
            <Button onClick={discard} disabled={!dirty}>
              Discard edits
            </Button>
            <Button type="default" loading={publishing} onClick={() => void publish()} disabled={dirty}>
              Publish as project
            </Button>
            <Button type="link" className="p-0" onClick={goBack}>
              Close
            </Button>
          </Space>
          <Text type="secondary" className="text-xs">
            Last updated: {new Date(row.updated_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </Text>
        </Space>
      </Card>
    </div>
  );
}
