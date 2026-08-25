import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserDTO, OrganizationDTO } from '@scheduler/shared';
import { api } from '../api/client.js';

interface AuthContextType {
  user: UserDTO | null;
  organization: OrganizationDTO | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: { email: string; password: string; fullName: string; organizationName: string }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [organization, setOrganization] = useState<OrganizationDTO | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('scheduler_jwt_token'));
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      const storedToken = localStorage.getItem('scheduler_jwt_token');
      if (storedToken) {
        try {
          const res = await api.auth.getMe();
          setUser(res.user);
          setOrganization(res.organization);
        } catch {
          // Token expired or invalid
          localStorage.removeItem('scheduler_jwt_token');
          setToken(null);
          setUser(null);
          setOrganization(null);
        }
      }
      setIsLoading(false);
    };

    void initAuth();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.auth.login({ email, password });
    localStorage.setItem('scheduler_jwt_token', res.token);
    setToken(res.token);
    setUser(res.user);
    setOrganization(res.organization);
  };

  const register = async (data: { email: string; password: string; fullName: string; organizationName: string }) => {
    const res = await api.auth.register(data);
    localStorage.setItem('scheduler_jwt_token', res.token);
    setToken(res.token);
    setUser(res.user);
    setOrganization(res.organization);
  };

  const logout = () => {
    localStorage.removeItem('scheduler_jwt_token');
    setToken(null);
    setUser(null);
    setOrganization(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
