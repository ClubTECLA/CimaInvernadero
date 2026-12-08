import { createContext, useContext, useEffect, useState } from "react";
import { API_URL } from "../utils/api";

const AuthContext = createContext(null);
const TOKEN_KEY = "token";
const LAST_ACTIVITY_KEY = "auth:last-activity";
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const ACTIVITY_WRITE_INTERVAL_MS = 15 * 1000;

function tokenExpiraEn(token) {
  try {
    const payload = token.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/");
    if (!payload) return 0;
    const decoded = JSON.parse(window.atob(payload));
    return Number(decoded.exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

function tokenValido(token, ahora = Date.now()) {
  const expiracion = tokenExpiraEn(token);
  return Boolean(token && expiracion > ahora);
}

function limpiarSesionAlmacenada() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LAST_ACTIVITY_KEY);
}

function leerSesionInicial() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!tokenValido(token)) {
    limpiarSesionAlmacenada();
    return null;
  }

  const ahora = Date.now();
  const ultimaActividad = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
  if (ultimaActividad && ahora - ultimaActividad >= IDLE_TIMEOUT_MS) {
    limpiarSesionAlmacenada();
    return null;
  }
  if (!ultimaActividad) localStorage.setItem(LAST_ACTIVITY_KEY, String(ahora));
  return token;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(leerSesionInicial);
  const [tokenVerificado, setTokenVerificado] = useState(null);
  const [isCheckingSession, setIsCheckingSession] = useState(() =>
    tokenValido(localStorage.getItem(TOKEN_KEY)),
  );

  useEffect(() => {
    if (!token || !tokenValido(token)) {
      setTokenVerificado(null);
      setIsCheckingSession(false);
      return undefined;
    }

    setIsCheckingSession(true);
    const controller = new AbortController();
    fetch(`${API_URL}/api/auth/verify`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((respuesta) => {
        if (!respuesta.ok) throw new Error("Sesión inválida");
        return respuesta.json();
      })
      .then(() => {
        setTokenVerificado(token);
        setIsCheckingSession(false);
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          limpiarSesionAlmacenada();
          setToken(null);
          setTokenVerificado(null);
          setIsCheckingSession(false);
        }
      });

    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;

    let temporizador;
    let ultimaEscritura = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || Date.now();

    function cerrarSesion() {
      limpiarSesionAlmacenada();
      setTokenVerificado(null);
      setToken(null);
      setIsCheckingSession(false);
    }

    function programarRevision() {
      window.clearTimeout(temporizador);
      const ahora = Date.now();
      const ultimaActividad = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || ahora;
      const expiracion = tokenExpiraEn(token);
      const inactividadRestante = IDLE_TIMEOUT_MS - (ahora - ultimaActividad);
      const tokenRestante = expiracion - ahora;

      if (inactividadRestante <= 0 || tokenRestante <= 0) {
        cerrarSesion();
        return;
      }
      temporizador = window.setTimeout(programarRevision, Math.min(inactividadRestante, tokenRestante));
    }

    function registrarActividad() {
      const ahora = Date.now();
      const ultimaActividad = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || ahora;
      if (ahora - ultimaActividad >= IDLE_TIMEOUT_MS) {
        cerrarSesion();
        return;
      }
      if (ahora - ultimaEscritura >= ACTIVITY_WRITE_INTERVAL_MS) {
        ultimaEscritura = ahora;
        localStorage.setItem(LAST_ACTIVITY_KEY, String(ahora));
      }
      programarRevision();
    }

    function sincronizarOtraPestana(event) {
      if (event.key === TOKEN_KEY && !event.newValue) {
        setTokenVerificado(null);
        setToken(null);
        setIsCheckingSession(false);
        return;
      }
      if (event.key === TOKEN_KEY && event.newValue && event.newValue !== token) {
        if (tokenValido(event.newValue)) {
          setTokenVerificado(null);
          setIsCheckingSession(true);
          setToken(event.newValue);
        }
        else cerrarSesion();
        return;
      }
      if (event.key === LAST_ACTIVITY_KEY) programarRevision();
    }

    const eventosActividad = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "focus"];
    eventosActividad.forEach((evento) => window.addEventListener(evento, registrarActividad, { passive: true }));
    window.addEventListener("storage", sincronizarOtraPestana);
    window.addEventListener("auth:logout", cerrarSesion);
    document.addEventListener("visibilitychange", registrarActividad);
    programarRevision();

    return () => {
      window.clearTimeout(temporizador);
      eventosActividad.forEach((evento) => window.removeEventListener(evento, registrarActividad));
      window.removeEventListener("storage", sincronizarOtraPestana);
      window.removeEventListener("auth:logout", cerrarSesion);
      document.removeEventListener("visibilitychange", registrarActividad);
    };
  }, [token]);

  const isAuthenticated = tokenVerificado === token && tokenValido(token);

  function login(nuevoToken) {
    if (!tokenValido(nuevoToken)) {
      logout();
      return;
    }
    localStorage.setItem(TOKEN_KEY, nuevoToken);
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    setTokenVerificado(null);
    setIsCheckingSession(true);
    setToken(nuevoToken);
  }

  function logout() {
    limpiarSesionAlmacenada();
    setTokenVerificado(null);
    setIsCheckingSession(false);
    setToken(null);
  }

  return (
    <AuthContext.Provider value={{ token, isAuthenticated, isCheckingSession, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
