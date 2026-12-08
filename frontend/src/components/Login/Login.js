import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";
import { Container } from "react-bootstrap";
import { AiOutlineEye, AiOutlineEyeInvisible } from "react-icons/ai";

import { API_URL } from "../../utils/api";

function Login() {
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  async function handleLogin() {
    if (!usuario || !password) {
      setError("Usuario y contraseña son obligatorios");
      return;
    }

    setCargando(true);
    setError(null);

    try {
      const res = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuario, password }),
      });

      const datos = await res.json();

      if (!res.ok) {
        setError(datos.error);
        return;
      }

      login(datos.token);
      const destino = location.state?.from;
      const rutaDestino = destino
        ? `${destino.pathname || "/"}${destino.search || ""}${destino.hash || ""}`
        : "/";
      navigate(rutaDestino, { replace: true });
    } catch {
      setError("Error al conectar con el servidor");
    } finally {
      setCargando(false);
    }
  }

  return (
    <Container className="login-section">
      <div className="login-card card-component">
        <h2>Iniciar sesión</h2>
        <p>Inicie sesión para administrar este sitio</p>

        {error && <div className="alert alert-danger" role="alert">{error}</div>}

        <div className="form-group mb-3">
          <label className="form-label fw-bold" htmlFor="login-usuario">Usuario</label>
          <input
            id="login-usuario"
            type="text"
            className="form-control"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            placeholder="admin"
            autoComplete="username"
            required
          />
        </div>

        <div className="form-group mb-3">
          <label className="form-label fw-bold" htmlFor="login-password">Contraseña</label>
          <div className="login-password-field">
            <input
              id="login-password"
              type={mostrarPassword ? "text" : "password"}
              className="form-control"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              className="login-password-toggle"
              aria-label={mostrarPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              aria-pressed={mostrarPassword}
              aria-controls="login-password"
              onClick={() => setMostrarPassword((visible) => !visible)}
            >
              {mostrarPassword ? <AiOutlineEyeInvisible aria-hidden="true" /> : <AiOutlineEye aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          className="btn btn-success w-100"
          onClick={handleLogin}
          disabled={cargando}
        >
          {cargando ? "Entrando..." : "Entrar"}
        </button>
      </div>
    </Container>
  );
}

export default Login;
