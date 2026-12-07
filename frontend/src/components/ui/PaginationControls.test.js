import { fireEvent, render, screen } from "@testing-library/react";
import PaginationControls from "./PaginationControls";

describe("PaginationControls", () => {
  test("comparte controles accesibles y limita los cambios al rango de páginas", () => {
    const onChange = jest.fn();
    render(
      <PaginationControls
        page={2}
        pageCount={4}
        onChange={onChange}
        ariaLabel="Paginación de prueba"
      />,
    );

    expect(screen.getByRole("navigation", { name: "Paginación de prueba" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Paginación de prueba" }).querySelector("span[aria-live='polite']"))
      .toHaveTextContent(/2 \/ 4\s*Página 2 de 4/);

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    const updatePage = onChange.mock.calls[0][0];
    expect(updatePage(2)).toBe(3);
    expect(updatePage(4)).toBe(4);

    fireEvent.click(screen.getByRole("button", { name: "Página anterior" }));
    const updatePrevious = onChange.mock.calls[1][0];
    expect(updatePrevious(2)).toBe(1);
    expect(updatePrevious(1)).toBe(1);
  });

  test("deshabilita ambos extremos cuando solo hay una página", () => {
    render(<PaginationControls page={1} pageCount={1} onChange={jest.fn()} ariaLabel="Una página" />);
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Página siguiente" })).toBeDisabled();
  });

  test("corrige inmediatamente una página fuera de rango al cambiarla", () => {
    const onChange = jest.fn();
    render(<PaginationControls page={9} pageCount={3} onChange={onChange} ariaLabel="Página fuera de rango" />);

    fireEvent.click(screen.getByRole("button", { name: "Página anterior" }));
    expect(onChange.mock.calls[0][0](9)).toBe(2);
  });
});
