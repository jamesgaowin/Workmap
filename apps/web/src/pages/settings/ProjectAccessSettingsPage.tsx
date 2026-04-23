import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Spin, Table, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type Row = { id: string; title: string; grantCount: number };

export function ProjectAccessSettingsPage() {
  const { workspaceId } = useWorkspace();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: projects, error: pErr } = await supabase
      .from('projects')
      .select('id, title')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .is('archived_at', null)
      .order('title', { ascending: true });
    if (pErr) {
      message.error(pErr.message);
      setLoading(false);
      return;
    }
    const { data: grants, error: gErr } = await supabase
      .from('project_access_grants')
      .select('project_id')
      .eq('workspace_id', workspaceId);
    if (gErr) {
      message.error(gErr.message);
      setLoading(false);
      return;
    }
    const countBy = new Map<string, number>();
    for (const g of grants ?? []) {
      const id = g.project_id as string;
      countBy.set(id, (countBy.get(id) ?? 0) + 1);
    }
    const list = (projects ?? []).map((p) => ({
      id: p.id as string,
      title: p.title as string,
      grantCount: countBy.get(p.id as string) ?? 0,
    }));
    setRows(list);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Project access</h1>
      <Text type="secondary">
        Each project&apos;s participants and roles are managed from the project detail page. Use this list to jump
        quickly.
      </Text>
      <Card className="mt-4" size="small">
        <Spin spinning={loading}>
          <Table<Row>
            rowKey="id"
            pagination={false}
            dataSource={rows}
            columns={[
              {
                title: 'Project',
                dataIndex: 'title',
                render: (t: string, r) => <Link to={`/app/projects/${r.id}`}>{t}</Link>,
              },
              { title: 'Participants', dataIndex: 'grantCount', width: 140 },
              {
                title: '',
                key: 'open',
                width: 120,
                render: (_, r) => <Link to={`/app/projects/${r.id}`}>Open</Link>,
              },
            ]}
          />
        </Spin>
      </Card>
    </div>
  );
}
