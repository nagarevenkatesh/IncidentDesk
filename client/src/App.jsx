import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { SiteLayout } from './layouts/SiteLayout.jsx';
import { AuthLayout } from './layouts/AuthLayout.jsx';
import { WorkspaceLayout } from './layouts/WorkspaceLayout.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { UnauthorizedPage } from './pages/WorkspacePage.jsx';
import { IncidentListPage } from './features/incidents/IncidentListPage.jsx';
import { IncidentCreatePage } from './features/incidents/IncidentCreatePage.jsx';
import { IncidentDetailPage } from './features/incidents/IncidentDetailPage.jsx';
import { UserManagementPage } from './features/users/UserManagementPage.jsx';
import { DashboardPage } from './features/dashboard/DashboardPage.jsx';
import { SettingsPage } from './features/settings/SettingsPage.jsx';

export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<HomePage />} />
          <Route path="unauthorized" element={<UnauthorizedPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route element={<AuthLayout />}>
          <Route path="login" element={<AuthPage mode="login" />} />
          <Route path="register" element={<AuthPage mode="register" />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="workspace" element={<WorkspaceLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="incidents" element={<IncidentListPage />} />
            <Route path="incidents/new" element={<IncidentCreatePage />} />
            <Route path="incidents/:id" element={<IncidentDetailPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route element={<ProtectedRoute roles={['admin']} />}>
              <Route path="users" element={<UserManagementPage />} />
            </Route>
            <Route path="admin" element={<Navigate to="/workspace" replace />} />
            <Route path="technician" element={<Navigate to="/workspace" replace />} />
            <Route path="reporter" element={<Navigate to="/workspace" replace />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  </BrowserRouter>;
}
