import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <section className="route-not-found" aria-labelledby="route-not-found-title">
      <span className="route-not-found__code" aria-hidden="true">404</span>
      <h1 id="route-not-found-title">No encontramos esta página</h1>
      <p>Revise la dirección o vuelva al monitoreo del sitio.</p>
      <Link className="route-not-found__home" to="/">Ir al inicio</Link>
    </section>
  );
}
