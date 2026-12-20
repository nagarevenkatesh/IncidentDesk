import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, login as loginRequest, logout as logoutRequest, register as registerRequest } from '../services/authService.js';
import { changeMyPassword, updateMyProfile } from '../services/accountService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getCurrentUser().then((currentUser) => {
      if (active) setUser(currentUser);
    }).catch((error) => {
      if (active && error.response?.status !== 401) setUser(null);
    }).finally(() => { if (active) setLoading(false); });
    const onExpired = () => setUser(null);
    window.addEventListener('incidentdesk:session-expired', onExpired);
    return () => {
      active = false;
      window.removeEventListener('incidentdesk:session-expired', onExpired);
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const result = await loginRequest(credentials);
    setUser(result.user);
    return result.user;
  }, []);

  const register = useCallback(async (details) => {
    const result = await registerRequest(details);
    setUser(result.user);
    return result.user;
  }, []);

  const logout = useCallback(async () => {
    try { await logoutRequest(); } finally { setUser(null); }
  }, []);

  const updateProfile = useCallback(async (profile) => {
    const updatedUser = await updateMyProfile(profile);
    setUser(updatedUser);
    return updatedUser;
  }, []);

  const changePassword = useCallback(async (passwords) => {
    const result = await changeMyPassword(passwords);
    setUser(null);
    return result;
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, updateProfile, changePassword }), [user, loading, login, register, logout, updateProfile, changePassword]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
