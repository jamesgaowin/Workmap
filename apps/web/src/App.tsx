import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AppLayout } from '@/components/AppLayout';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { MessagesPage } from '@/pages/MessagesPage';
import { OnboardingPage } from '@/pages/OnboardingPage';
import { OrganizationPage } from '@/pages/OrganizationPage';
import { ProjectDetailPage } from '@/pages/ProjectDetailPage';
import { ProjectListPage } from '@/pages/ProjectListPage';
import { WorkMapDraftEditorPage } from '@/pages/WorkMapDraftEditorPage';
import { WorkMapPage } from '@/pages/WorkMapPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SearchPage } from '@/pages/SearchPage';
import { SignInPage } from '@/pages/SignInPage';
import { TasksPage } from '@/pages/TasksPage';
import { HandleInvitationsPage } from '@/pages/HandleInvitationsPage';
import { InviteRoutePage } from '@/pages/InviteRoutePage';
import { MembersSettingsPage } from '@/pages/settings/MembersSettingsPage';
import { OrgStructureSettingsPage } from '@/pages/settings/OrgStructureSettingsPage';
import { RecycleBinSettingsPage } from '@/pages/settings/RecycleBinSettingsPage';
import { FeaturePermissionsSettingsPage } from '@/pages/settings/FeaturePermissionsSettingsPage';
import { AdministratorsSettingsPage } from '@/pages/settings/AdministratorsSettingsPage';
import { KaPeopleSettingsPage } from '@/pages/settings/KaPeopleSettingsPage';
import { SettingsLayout } from '@/pages/settings/SettingsLayout';
import { TagsSettingsPage } from '@/pages/settings/TagsSettingsPage';
import { TeamSettingsPage } from '@/pages/settings/TeamSettingsPage';
import { ProjectAccessSettingsPage } from '@/pages/settings/ProjectAccessSettingsPage';
import { TaskTypesSettingsPage } from '@/pages/settings/TaskTypesSettingsPage';

const LEGACY_WORK_MAP_MIND_ROUTE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function WorkMapMindMapRouteRedirect() {
  const { id } = useParams<{ id: string }>();
  if (id && LEGACY_WORK_MAP_MIND_ROUTE_ID_RE.test(id)) {
    return <Navigate to={`/app/work-map?map=${encodeURIComponent(id)}`} replace />;
  }
  return <Navigate to="/app/work-map" replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signin/email" element={<SignInPage />} />
        <Route path="/signinNew" element={<SignInPage />} />
        <Route path="/login" element={<SignInPage />} />
        <Route path="/sign_up" element={<SignInPage />} />
        <Route path="/forgot_password" element={<SignInPage />} />
        <Route path="/forgot-password" element={<SignInPage />} />
        <Route path="/" element={<Navigate to="/signin" replace />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
        <Route path="/invite/:token" element={<InviteRoutePage />} />
        <Route path="/handle-invitations" element={<HandleInvitationsPage />} />
        <Route path="/organization" element={<OrganizationPage />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate to="todo" replace />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="todo" element={<TasksPage />} />
          <Route path="tasks" element={<Navigate to="/app/todo" replace />} />
          <Route path="projects" element={<ProjectListPage />} />
          <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="work-map" element={<WorkMapPage />} />
          <Route path="work-map/drafts/:draftId" element={<WorkMapDraftEditorPage />} />
          <Route path="work-map/mind/:id" element={<WorkMapMindMapRouteRedirect />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="settings" element={<SettingsLayout />}>
            <Route index element={<Navigate to="team" replace />} />
            <Route path="team" element={<TeamSettingsPage />} />
            <Route path="members" element={<MembersSettingsPage />} />
            <Route path="admins" element={<AdministratorsSettingsPage />} />
            <Route path="project-access" element={<ProjectAccessSettingsPage />} />
            <Route path="org" element={<OrgStructureSettingsPage />} />
            <Route path="ka-people" element={<KaPeopleSettingsPage />} />
            <Route path="tags" element={<TagsSettingsPage />} />
            <Route path="features" element={<FeaturePermissionsSettingsPage />} />
            <Route path="task-types" element={<TaskTypesSettingsPage />} />
            <Route path="recycle" element={<RecycleBinSettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/signin" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
