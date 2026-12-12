import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Navbar from "./Navbar";

jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  NavLink: ({ to, children, className, ...props }) => {
    const linkProps = { ...props };
    delete linkProps.end;
    return (
      <a href={to} className={typeof className === "function" ? className({ isActive: false }) : className} {...linkProps}>
        {children}
      </a>
    );
  },
  useLocation: () => ({ pathname: "/", search: "", hash: "", state: null }),
  useNavigate: () => jest.fn(),
}), { virtual: true });

jest.mock("../context/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: false, logout: jest.fn() }),
}));

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: true,
    media: "(max-width: 767.98px)",
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }));
});

test("mantiene el foco dentro del menú móvil y lo devuelve al cerrarlo con Escape", async () => {
  render(<Navbar />);

  const toggle = screen.getByRole("button", { name: "Abrir navegación" });
  fireEvent.click(toggle);

  const menu = document.getElementById("responsive-navbar-nav");
  const menuLinks = menu.querySelectorAll("a[href]");
  await waitFor(() => expect(menuLinks[0]).toHaveFocus());
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(document.body.style.overflow).toBe("hidden");

  const focusableItems = menu.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  const first = focusableItems[0];
  const last = focusableItems[focusableItems.length - 1];

  last.focus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(first).toHaveFocus();

  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();

  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(toggle).toHaveFocus());
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(document.body.style.overflow).toBe("");
});
