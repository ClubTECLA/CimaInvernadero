import React, { useState, useEffect } from "react";
import Navbar from "react-bootstrap/Navbar";
import Nav from "react-bootstrap/Nav";
import Container from "react-bootstrap/Container";
import { Link, NavLink } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";

import logo from "../Assets/logo_uabc.png";
import {
  WiLightning,
  WiThermometerExterior,
} from "react-icons/wi";
import { FiHome, FiSettings, FiSun, FiMoon, FiChevronLeft, FiChevronRight, FiSliders, FiLogIn, FiLogOut } from "react-icons/fi";

function NavBar() {
  const { isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const [expand, updateExpander] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [navColour, updateNavbar] = useState(false);
  const [theme, setTheme] = useState(() => {
    const temaGuardado = localStorage.getItem("invernadero-theme") || "light";
    document.documentElement.dataset.theme = temaGuardado;
    return temaGuardado;
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("invernadero-theme", theme);
  }, [theme]);

  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 767.98px)");
    const resetCollapsedState = (event) => {
      if (event.matches) {
        setCollapsed(false);
      }
      updateExpander(false);
    };

    resetCollapsedState(mobileViewport);
    mobileViewport.addEventListener("change", resetCollapsedState);
    return () => mobileViewport.removeEventListener("change", resetCollapsedState);
  }, []);

  useEffect(() => {
    if (!expand) return undefined;

    const closeOnEscape = (event) => {
      if (event.key === "Escape") updateExpander(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [expand]);

  const navLink = (to, label, icon, end = false) => (
    <Nav.Link
      as={NavLink}
      to={to}
      end={end}
      onClick={() => updateExpander(false)}
      aria-label={label}
      title={collapsed ? label : undefined}
    >
      {icon}
      {label}
    </Nav.Link>
  );

  useEffect(() => {
    function scrollHandler() {
      if (window.scrollY >= 1) updateNavbar(true);
      else updateNavbar(false);
    }
    document.addEventListener("scroll", scrollHandler);
    return () => document.removeEventListener("scroll", scrollHandler);
  }, []);

  return (
    <Navbar
      expanded={expand}
      fixed="top"
      expand="md"
      className={`${navColour ? "sticky" : "navbar"}${collapsed ? " navbar-collapsed" : ""}`}
    >
      <Container>
        <Navbar.Brand as={Link} to="/" className="d-flex" onClick={() => updateExpander(false)}>
          <img src={logo} className="img-fluid logo" alt="UABC" />
          <p>Monitorin</p>
        </Navbar.Brand>
        <button
          type="button"
          className="sidebar-collapse-button d-none d-md-grid"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={collapsed ? "Expandir menú" : "Minimizar menú"}
          title={collapsed ? "Expandir menú" : "Minimizar menú"}
        >
          {collapsed ? <FiChevronRight aria-hidden="true" /> : <FiChevronLeft aria-hidden="true" />}
        </button>
        <Navbar.Toggle
          aria-controls="responsive-navbar-nav"
          aria-label={expand ? "Cerrar navegación" : "Abrir navegación"}
          onClick={() => {
            updateExpander(expand ? false : "expanded");
          }}
        >
          <span></span>
          <span></span>
          <span></span>
        </Navbar.Toggle>
        {expand && <button className="mobile-nav-backdrop" type="button" aria-label="Cerrar menú" onClick={() => updateExpander(false)} />}
        <Navbar.Collapse id="responsive-navbar-nav">
          <Nav className="nav-primary">
            <Nav.Item>
              {navLink("/", "Inicio", <FiHome className="nav-icon" />, true)}
            </Nav.Item>
            <Nav.Item>
              {navLink("/datos", "Historial", <WiThermometerExterior className="nav-icon" />)}
            </Nav.Item>
            <Nav.Item>
              {navLink("/dispositivos", "Nodos", <WiLightning className="nav-icon" />)}
            </Nav.Item>
            <Nav.Item>{navLink("/control", "Tareas", <FiSliders className="nav-icon" />)}</Nav.Item>
            {isAuthenticated && <Nav.Item>{navLink("/configuracion", "Configuración", <FiSettings className="nav-icon" />)}</Nav.Item>}
          </Nav>
          <Nav className="nav-secondary">
            <Nav.Item className="theme-nav-item">
              {collapsed ? (
                <button type="button" className="theme-switch theme-switch-compact" onClick={() => setTheme((actual) => actual === "dark" ? "light" : "dark")} aria-label={`Cambiar a modo ${theme === "dark" ? "claro" : "oscuro"}`} title={`Cambiar a modo ${theme === "dark" ? "claro" : "oscuro"}`}>
                  {theme === "dark" ? <FiMoon aria-hidden="true" /> : <FiSun aria-hidden="true" />}
                </button>
              ) : (
                <div className="theme-switch" role="group" aria-label="Seleccionar tema">
                  <button type="button" className={`theme-switch-button${theme === "light" ? " active" : ""}`} onClick={() => setTheme("light")} aria-pressed={theme === "light"} aria-label="Usar modo claro" title="Usar modo claro"><FiSun aria-hidden="true" /></button>
                  <button type="button" className={`theme-switch-button${theme === "dark" ? " active" : ""}`} onClick={() => setTheme("dark")} aria-pressed={theme === "dark"} aria-label="Usar modo oscuro" title="Usar modo oscuro"><FiMoon aria-hidden="true" /></button>
                </div>
              )}
            </Nav.Item>

            <Nav.Item>
              {isAuthenticated ? (
                <Nav.Link
                  onClick={() => {
                    logout();
                    navigate("/");
                  }}
                  aria-label="Cerrar sesión"
                  title={collapsed ? "Cerrar sesión" : undefined}
                >
                  <FiLogOut className="nav-icon" aria-hidden="true" />Cerrar sesión
                </Nav.Link>
              ) : (
                <Nav.Link as={Link} to="/login" aria-label="Iniciar sesión" title={collapsed ? "Iniciar sesión" : undefined}>
                  <FiLogIn className="nav-icon" aria-hidden="true" />Iniciar sesión
                </Nav.Link>
              )}
            </Nav.Item>
          </Nav>
          <div className="sidebar-botanical" aria-hidden="true">
            <svg viewBox="0 0 240 130" fill="none" focusable="false">
              <path d="M8 118C69 98 126 72 224 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M53 101C37 80 20 78 8 81c10 15 23 24 47 21Zm43-21C86 56 88 39 95 25c14 15 16 31 5 55Zm39-23c-2-19 7-34 20-42 5 18 1 32-17 45Zm-11 29c17-18 35-19 49-13-10 15-25 23-48 17Z" fill="currentColor" fillOpacity=".25" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </div>
        </Navbar.Collapse>
      </Container>
    </Navbar>
  );
}

export default NavBar;
