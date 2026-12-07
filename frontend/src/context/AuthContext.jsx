import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { authApi, TOKEN_KEY, USE_MOCK_DATA } from "../api/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(USE_MOCK_DATA ? { username: "demo", role: "admin" } : null);
  const [loading, setLoading] = useState(!USE_MOCK_DATA && Boolean(localStorage.getItem(TOKEN_KEY)));

  useEffect(() => {
    if (USE_MOCK_DATA || !localStorage.getItem(TOKEN_KEY)) return;
    authApi.me().then(setUser).catch(() => localStorage.removeItem(TOKEN_KEY)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const expire = () => { localStorage.removeItem(TOKEN_KEY); setUser(null); };
    window.addEventListener("network-auth-expired", expire);
    return () => window.removeEventListener("network-auth-expired", expire);
  }, []);

  const authenticate = async (method, credentials) => {
    const result = await authApi[method](credentials);
    localStorage.setItem(TOKEN_KEY, result.access_token);
    setUser(result.user);
    return result.user;
  };

  const value = useMemo(() => ({
    user,
    loading,
    isAdmin: user?.role === "admin",
    login: (credentials) => authenticate("login", credentials),
    bootstrap: (credentials) => authenticate("bootstrap", credentials),
    logout: () => { localStorage.removeItem(TOKEN_KEY); setUser(null); },
  }), [user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
