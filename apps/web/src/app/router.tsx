import { createBrowserRouter, Navigate } from 'react-router';
import { homeFor } from '../auth/access';
import { useAuth } from '../auth/AuthProvider';
import { RequireAccess } from '../auth/guards';
import { TeamGuard } from '../components/TeamViews';
import { FullPageSpinner } from '../components/ui';
import { EmployeeLayout } from '../layouts/EmployeeLayout';
import { OwnerLayout } from '../layouts/OwnerLayout';
import { EmployeeMorePage } from '../pages/employee/MorePage';
import { MyDayPage } from '../pages/employee/MyDayPage';
import { MyHoursPage } from '../pages/employee/MyHoursPage';
import { MySalaryPage } from '../pages/employee/MySalaryPage';
import { MyTravelPage } from '../pages/employee/MyTravelPage';
import { MyTasksPage } from '../pages/employee/MyTasksPage';
import { ProfilePage } from '../pages/employee/ProfilePage';
import { TeamAlertsPage } from '../pages/employee/team/TeamAlertsPage';
import { TeamHoursPage } from '../pages/employee/team/TeamHoursPage';
import { TeamLivePage } from '../pages/employee/team/TeamLivePage';
import { TeamMemberPage } from '../pages/employee/team/TeamMemberPage';
import { UpdatesPage as MyUpdatesPage } from '../pages/employee/UpdatesPage';
import { ChatsPage } from '../pages/ChatsPage';
import { ClientLayout } from '../layouts/ClientLayout';
import { ClientProjectsPage } from '../pages/client/ClientProjectsPage';
import { NewRequestPage } from '../pages/client/NewRequestPage';
import { ClientsPage } from '../pages/owner/ClientsPage';
import { CompletionPage } from '../pages/CompletionPage';
import { HealthPage } from '../pages/HealthPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { AccessRulesPage } from '../pages/owner/AccessRulesPage';
import { AlertsPage } from '../pages/owner/AlertsPage';
import { DepartmentsPage } from '../pages/owner/DepartmentsPage';
import { HolidaysPage } from '../pages/owner/HolidaysPage';
import { EmployeeDetailPage } from '../pages/owner/EmployeeDetailPage';
import { EmployeesPage } from '../pages/owner/EmployeesPage';
import { FieldVisitsPage } from '../pages/owner/FieldVisitsPage';
import { InvitesPage } from '../pages/owner/InvitesPage';
import { LivePage } from '../pages/owner/LivePage';
import { MorePage } from '../pages/owner/MorePage';
import { OverviewPage } from '../pages/owner/OverviewPage';
import { SalaryPage } from '../pages/owner/SalaryPage';
import { SalarySlipPage } from '../pages/owner/SalarySlipPage';
import { NewProjectPage } from '../pages/owner/projects/NewProjectPage';
import { ProjectDetailPage } from '../pages/owner/projects/ProjectDetailPage';
import { ProjectsPage } from '../pages/owner/projects/ProjectsPage';
import { TasksPage } from '../pages/owner/TasksPage';
import { UpdatesPage } from '../pages/owner/UpdatesPage';
import { DownloadsPage } from '../pages/public/DownloadsPage';
import { ForgotPasswordPage } from '../pages/public/ForgotPasswordPage';
import { LoginPage } from '../pages/public/LoginPage';
import { RegisterPage } from '../pages/register/RegisterPage';

/** "/" sends each user to their own home. */
function RootRedirect() {
  const { snapshot } = useAuth();
  if (snapshot.status === 'unknown') return <FullPageSpinner />;
  return <Navigate to={snapshot.user ? homeFor(snapshot.user.role) : '/login'} replace />;
}

export const router = createBrowserRouter([
  { path: '/', element: <RootRedirect /> },
  { path: '/status', element: <HealthPage /> },
  // Public for everyone, signed in or not (agent installers, Phase 11).
  { path: '/downloads', element: <DownloadsPage /> },
  {
    element: <RequireAccess role="public-only" />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  {
    element: <RequireAccess role="OWNER" />,
    children: [
      {
        path: '/owner',
        element: <OwnerLayout />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: 'live', element: <LivePage /> },
          { path: 'alerts', element: <AlertsPage /> },
          { path: 'employees', element: <EmployeesPage /> },
          { path: 'employees/:id', element: <EmployeeDetailPage /> },
          { path: 'field-visits', element: <FieldVisitsPage /> },
          { path: 'invites', element: <InvitesPage /> },
          { path: 'departments', element: <DepartmentsPage /> },
          { path: 'holidays', element: <HolidaysPage /> },
          { path: 'salary', element: <SalaryPage /> },
          { path: 'salary/slips/:id', element: <SalarySlipPage /> },
          { path: 'access-rules', element: <AccessRulesPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/new', element: <NewProjectPage /> },
          { path: 'projects/:id', element: <ProjectDetailPage /> },
          { path: 'tasks', element: <TasksPage /> },
          { path: 'completion', element: <CompletionPage /> },
          { path: 'updates', element: <UpdatesPage /> },
          // Phase 18.
          { path: 'clients', element: <ClientsPage /> },
          { path: 'chats', element: <ChatsPage base="/owner" /> },
          { path: 'chats/:id', element: <ChatsPage base="/owner" /> },
          { path: 'more', element: <MorePage /> },
        ],
      },
    ],
  },
  {
    element: <RequireAccess role="EMPLOYEE" />,
    children: [
      {
        path: '/me',
        element: <EmployeeLayout />,
        children: [
          { index: true, element: <MyDayPage /> },
          { path: 'tasks', element: <MyTasksPage /> },
          { path: 'updates', element: <MyUpdatesPage /> },
          { path: 'hours', element: <MyHoursPage /> },
          { path: 'salary', element: <MySalaryPage /> },
          { path: 'travel', element: <MyTravelPage /> },
          { path: 'profile', element: <ProfilePage /> },
          { path: 'completion', element: <CompletionPage /> },
          // Phase 18.
          { path: 'chats', element: <ChatsPage base="/me" /> },
          { path: 'chats/:id', element: <ChatsPage base="/me" /> },
          { path: 'more', element: <EmployeeMorePage /> },
          // Phase 13: sub-admins only (the server checks the departments on every request).
          {
            path: 'team',
            element: <TeamGuard />,
            children: [
              { index: true, element: <TeamLivePage /> },
              { path: 'alerts', element: <TeamAlertsPage /> },
              { path: 'hours', element: <TeamHoursPage /> },
              { path: 'members/:id', element: <TeamMemberPage /> },
              // Phase 14: projects and tasks in their scope (the server checks every request).
              { path: 'projects', element: <ProjectsPage scope="team" /> },
              { path: 'projects/new', element: <NewProjectPage scope="team" /> },
              { path: 'projects/:id', element: <ProjectDetailPage scope="team" /> },
              { path: 'tasks', element: <TasksPage scope="team" /> },
              // 2026-12-11: the field visits of their departments' field workers.
              { path: 'field-visits', element: <FieldVisitsPage team /> },
            ],
          },
        ],
      },
    ],
  },
  {
    // Phase 19: client pages (role CLIENT only; employees and the owner are sent home).
    element: <RequireAccess role="CLIENT" />,
    children: [
      {
        path: '/client',
        element: <ClientLayout />,
        children: [
          { index: true, element: <ClientProjectsPage /> },
          { path: 'new', element: <NewRequestPage /> },
          { path: 'chats', element: <ChatsPage base="/client" /> },
          { path: 'chats/:id', element: <ChatsPage base="/client" /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);
