import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { apiUrl } from '../lib/api';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../types/models';

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
  serverVerified: boolean;
  adminChecking: boolean;
  authError: string | null;
  getIdToken: () => Promise<string | null>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  revokeAllSessions: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [serverVerified, setServerVerified] = useState(false);
  const [adminChecking, setAdminChecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthError(null);

      if (!nextUser || !nextUser.emailVerified) {
        setIsAdmin(false);
        setServerVerified(false);
        setAdminChecking(false);
        setAuthReady(true);
        return;
      }

      if (nextUser.email?.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
        setIsAdmin(false);
        setServerVerified(false);
        setAdminChecking(false);
        setAuthReady(true);
        return;
      }

      setAdminChecking(true);
      try {
        const token = await nextUser.getIdToken();
        const resp = await fetch(apiUrl('/api/admin/verify'), {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-LT-Client': 'lt-apps-web',
          },
        });
        if (!active) return;
        if (resp.ok) {
          setIsAdmin(true);
          setServerVerified(true);
        } else {
          setIsAdmin(false);
          setServerVerified(false);
        }
      } catch {
        if (!active) return;
        setIsAdmin(false);
        setServerVerified(false);
      } finally {
        if (active) {
          setAdminChecking(false);
          setAuthReady(true);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const getIdToken = async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  };

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to complete Google sign-in.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(message);
      }
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    try {
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => null);
        if (token) {
          await fetch(apiUrl('/api/admin/logout'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'X-LT-Client': 'lt-apps-web',
            },
          }).catch(() => {});
        }
      }
      await signOut(auth);
      setIsAdmin(false);
      setServerVerified(false);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to sign out.'
      );
    }
  };

  const revokeAllSessions = async () => {
    setAuthError(null);
    try {
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => null);
        if (token) {
          await fetch(apiUrl('/api/admin/revoke-sessions'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'X-LT-Client': 'lt-apps-web',
            },
          }).catch(() => {});
        }
      }
      await signOut(auth);
      setIsAdmin(false);
      setServerVerified(false);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to revoke sessions.'
      );
    }
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        isAdmin,
        serverVerified,
        adminChecking,
        authError,
        getIdToken,
        signInWithGoogle,
        signOutUser,
        revokeAllSessions,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
