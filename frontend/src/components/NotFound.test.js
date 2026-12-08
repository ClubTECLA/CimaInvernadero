import { render, screen } from "@testing-library/react";
import NotFound from "./NotFound";

jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}), { virtual: true });

test("explica la ruta ausente y ofrece una navegación al inicio", () => {
  render(<NotFound />);

  expect(screen.getByRole("heading", { name: "No encontramos esta página" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ir al inicio" })).toHaveAttribute("href", "/");
});
