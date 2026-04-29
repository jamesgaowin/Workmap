import { Link, Outlet, useLocation } from 'react-router-dom';
import { Layout, Menu } from 'antd';

const { Sider, Content } = Layout;

const items = [
  { key: '/app/settings/team', label: <Link to="/app/settings/team">Team profile</Link> },
  { key: '/app/settings/members', label: <Link to="/app/settings/members">Members & access</Link> },
  { key: '/app/settings/admins', label: <Link to="/app/settings/admins">Administrators</Link> },
  {
    key: '/app/settings/project-access',
    label: <Link to="/app/settings/project-access">Project access</Link>,
  },
  { key: '/app/settings/org', label: <Link to="/app/settings/org">Org structure</Link> },
  { key: '/app/settings/ka-people', label: <Link to="/app/settings/ka-people">KA people</Link> },
  { key: '/app/settings/tags', label: <Link to="/app/settings/tags">Tags</Link> },
  {
    key: '/app/settings/features',
    label: <Link to="/app/settings/features">Feature permissions</Link>,
  },
  { key: '/app/settings/task-types', label: <Link to="/app/settings/task-types">Task types</Link> },
  { key: '/app/settings/recycle', label: <Link to="/app/settings/recycle">Recycle bin</Link> },
];

export function SettingsLayout() {
  const loc = useLocation();
  return (
    <Layout className="aimlink-setting">
      <Sider width={240} className="aimlink-setting-left" theme="light">
        <Menu
          mode="inline"
          selectedKeys={[loc.pathname]}
          items={items}
          className="aimlink-setting-menu"
          style={{ height: '100%' }}
        />
      </Sider>
      <Content className="aimlink-setting-main">
        <div className="aimlink-setting-page-shell">
          <Outlet />
        </div>
      </Content>
    </Layout>
  );
}
