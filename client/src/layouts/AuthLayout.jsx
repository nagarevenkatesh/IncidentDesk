import { Outlet } from 'react-router-dom';

export function AuthLayout() {
  return <main className="auth-route-shell"><Outlet /></main>;
}
