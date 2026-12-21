import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../api/client';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const token = localStorage.getItem('auction_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
    } catch {
      localStorage.removeItem('auction_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('auction_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    localStorage.setItem('auction_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogleToken = useCallback(async (accessToken) => {
    const { data } = await api.post('/auth/google', { accessToken });
    localStorage.setItem('auction_token', data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const setSession = useCallback((token, sessionUser) => {
    localStorage.setItem('auction_token', token);
    setUser(sessionUser);
  }, []);

  const logout = () => {
    localStorage.removeItem('auction_token');
    supabase.auth.signOut().catch(() => {});
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, loginWithGoogleToken, logout, setSession, refreshUser: loadMe }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
