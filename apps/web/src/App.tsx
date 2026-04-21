import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ReactFlowProvider } from '@xyflow/react';
import { AppLayout } from '@/components/AppLayout';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { MessagesPage } from '@/pages/MessagesPage';
import { OnboardingPage } from '@/pages/OnboardingPage';
import { OrganizationPage } from '@/pages/OrganizationPage';
import { ProjectDetailPage } from '@/pages/ProjectDetailPage';
import { ProjectListPage } from '@/pages/ProjectListPage';
import { ProjectMapDraftEditorPage } from '@/pages/ProjectMapDraftEditorPage';
import { ProjectMapPage } from '@/pages/ProjectMapPage';
import { MindMapEditorPage } from '@/pages/mind-map/MindMapEditorPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SearchPage } from '@/pages/SearchPage';
import { SignInPage } from '@/pages/SignInPage';
import { TasksPage } from '@/pages/TasksPage';
import { TodoPage } from '@/pages/TodoPage';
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
        <Route path="/organization" element={<OrganizationPage />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate to="todo" replace />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="todo" element={<TodoPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="projects" element={<ProjectListPage />} />
          <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="project-map" element={<ProjectMapPage />} />
          <Route path="project-map/drafts/:draftId" element={<ProjectMapDraftEditorPage />} />
          <Route
            path="project-map/mind/:id"
            element={(
              <ReactFlowProvider>
                <MindMapEditorPage />
              </ReactFlowProvider>
            )}
          />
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
            <Route path="recycle" element={<RecycleBinSettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/signin" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
