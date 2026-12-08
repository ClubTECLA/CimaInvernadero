import NavBar from "./components/Navbar";
import Preloader from "./components/Pre";
import Footer from "./components/Footer";
import { BrowserRouter as Router, Route, Routes } from "react-router-dom";
import { useEffect, useState } from "react";
import { lazy, Suspense } from "react";

import "./style.css";
import { AuthProvider } from "./context/AuthContext";
import { SiteDimensionsProvider } from "./context/SiteDimensionsContext";
import { LocationProvider } from "./context/LocationContext";
import AppErrorBoundary from "./components/AppErrorBoundary";
import ProtectedRoute from "./components/ProtectedRoute";
import NotFound from "./components/NotFound";

const Login = lazy(() => import("./components/Login/Login"));
const Home = lazy(() => import("./components/Inicio/Home"));
const Datos = lazy(() => import("./components/Datos/Datos"));
const Dispositivos = lazy(
  () => import("./components/Dispositivos/Dispositivos"),
);
const Configuracion = lazy(
  () => import("./components/Configuracion/Configuracion"),
);
const Control = lazy(() => import("./components/Control/Control"));

function MainLandmark({ children }) {
  return <main className="app-route-main">{children}</main>;
}

function App() {
  const [load, updateLoad] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      updateLoad(false);
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  return (
    <AuthProvider>
      <LocationProvider>
       <SiteDimensionsProvider>
       <Router>
        <Preloader load={load} />
        <div className="App" id={load ? "no-scroll" : "scroll"}>
          <a className="skip-to-content" href="#main-content">Saltar al contenido principal</a>
          <NavBar />
          <div className="app-content" id="main-content" tabIndex="-1">
            <AppErrorBoundary>
              <Suspense fallback={<div className="app-loading" role="status">Cargando pantalla…</div>}>
                <Routes>
                  <Route path="/login" element={<MainLandmark><Login /></MainLandmark>} />
                  <Route path="/" element={<Home />} />
                  <Route path="/datos" element={<MainLandmark><Datos /></MainLandmark>} />
                  <Route path="/dispositivos" element={<MainLandmark><Dispositivos /></MainLandmark>} />
                  <Route path="/control" element={<MainLandmark><Control /></MainLandmark>} />
                  <Route path="/configuracion" element={<ProtectedRoute><MainLandmark><Configuracion /></MainLandmark></ProtectedRoute>} />
                  <Route path="*" element={<MainLandmark><NotFound /></MainLandmark>} />
                </Routes>
              </Suspense>
            </AppErrorBoundary>
          </div>
          <Footer />
        </div>
       </Router>
       </SiteDimensionsProvider>
      </LocationProvider>
    </AuthProvider>
  );
}

export default App;
