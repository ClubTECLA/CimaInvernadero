import { createContext, useContext, useEffect, useState } from "react";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(localStorage.getItem("token"));

  useEffect(() => {
    const cerrarSesionVencida = () => setToken(null);
    window.addEventListener("auth:logout", cerrarSesionVencida);
    return () => window.removeEventListener("auth:logout", cerrarSesionVencida);
  }, []);

  const isAuthenticated = !!token;

  function login(nuevoToken) {
    localStorage.setItem("token", nuevoToken);
    setToken(nuevoToken);
  }

  function logout() {
    localStorage.removeItem("token");
    setToken(null);
  }

  return (
    <AuthContext.Provider value={{ token, isAuthenticated, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
