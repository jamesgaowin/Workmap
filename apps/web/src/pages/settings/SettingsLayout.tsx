import { Link, Outlet, useLocation } from 'react-router-dom';
import { Layout, Menu } from 'antd';

const { Sider, Content } = Layout;

const items = [
  { key: '/app/settings/team', label: <Link to="/app/settings/team">Team profile</Link> },
  { key: '/app/settings/members', label: <Link to="/app/settings/members">Members & access</Link> },
  {
    key: '/app/settings/project-access',
    label: <Link to="/app/settings/project-access">Project access</Link>,
  },
  { key: '/app/settings/org', label: <Link to="/app/settings/org">Org structure</Link> },
  { key: '/app/settings/tags', label: <Link to="/app/settings/tags">Tags</Link> },
  {
    key: '/app/settings/features',
    label: <Link to="/app/settings/features">Feature permissions</Link>,
  },
  { key: '/app/settings/recycle', label: <Link to="/app/settings/recycle">Recycle bin</Link> },
];

export function SettingsLayout() {
  const loc = useLocation();
  return (
    <Layout className="min-h-[480px] bg-transparent">
      <Sider width={220} className="bg-white" theme="light">
        <Menu mode="inline" selectedKeys={[loc.pathname]} items={items} style={{ height: '100%' }} />
      </Sider>
      <Content className="pl-6">
        <Outlet />
      </Content>
    </Layout>
  );
}
