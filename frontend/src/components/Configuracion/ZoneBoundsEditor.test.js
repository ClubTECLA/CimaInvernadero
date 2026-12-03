import { limitesRectanguloDesdePuntos } from "./ZoneBoundsEditor";
import { fireEvent, render, screen } from "@testing-library/react";
import ZoneBoundsEditor from "./ZoneBoundsEditor";

function pointerEvent(type, values) {
  const event = new Event(type, { bubbles: true });
  Object.entries(values).forEach(([key, value]) => Object.defineProperty(event, key, { value }));
  return event;
}

describe("límites de zona dibujados en el plano", () => {
  test("ordena los extremos aunque el arrastre empiece desde abajo y a la derecha", () => {
    expect(limitesRectanguloDesdePuntos({ x: 5, y: 2.5 }, { x: 1, y: 0.5 })).toEqual({
      largo_inicio: "1.00",
      largo_fin: "5.00",
      ancho_inicio: "0.50",
      ancho_fin: "2.50",
    });
  });

  test("no guarda un trazo que se redondea a ancho o alto cero", () => {
    expect(limitesRectanguloDesdePuntos({ x: 1, y: 1 }, { x: 1.004, y: 2 })).toBeNull();
    expect(limitesRectanguloDesdePuntos({ x: 1, y: 1 }, { x: 2, y: 1.004 })).toBeNull();
  });

  test("convierte un arrastre sobre el plano a límites en metros", () => {
    const onChange = jest.fn();
    render(<ZoneBoundsEditor dimensions={{ largo: 10, ancho: 5 }} zones={[]} values={{ largo_inicio: "", largo_fin: "", ancho_inicio: "", ancho_fin: "" }} onChange={onChange} />);
    const canvas = screen.getByRole("img", { name: /plano para dibujar una zona/i });
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200 });

    fireEvent(canvas, pointerEvent("pointerdown", { pointerId: 1, isPrimary: true, button: 0, clientX: 160, clientY: 120 }));
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 1, isPrimary: true, button: 0, clientX: 40, clientY: 40 }));

    expect(onChange).toHaveBeenCalledWith({
      largo_inicio: "1.00",
      largo_fin: "5.00",
      ancho_inicio: "0.50",
      ancho_fin: "2.50",
    });
  });

  test("mantiene el rectángulo y las medidas sincronizados durante el arrastre", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[]}
        values={{ largo_inicio: "0", largo_fin: "10", ancho_inicio: "0", ancho_fin: "5" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("img", { name: /plano para dibujar una zona/i });
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200 });

    fireEvent(canvas, pointerEvent("pointerdown", { pointerId: 1, isPrimary: true, button: 0, clientX: 160, clientY: 120 }));
    expect(container.querySelector(".zone-bounds-draft")).not.toBeInTheDocument();
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 1, clientX: 40, clientY: 40 }));

    const draft = container.querySelector(".zone-bounds-draft");
    expect(draft).toHaveStyle({ left: "10%", top: "10%", width: "40%", height: "40%" });
    expect(screen.getByText("Largo: 1.00–5.00 m · Ancho: 0.50–2.50 m")).toBeInTheDocument();

    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 1, clientX: 40, clientY: 40 }));
    expect(onChange).toHaveBeenCalledWith({
      largo_inicio: "1.00",
      largo_fin: "5.00",
      ancho_inicio: "0.50",
      ancho_fin: "2.50",
    });
  });

  test("coloca los límites guardados en su ubicación proporcional del plano", () => {
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 9.7, ancho: 6.72 }}
        zones={[]}
        values={{ largo_inicio: "7.08", largo_fin: "9.70", ancho_inicio: "3.60", ancho_fin: "6.72" }}
        onChange={jest.fn()}
      />,
    );

    const draft = container.querySelector(".zone-bounds-draft");
    expect(Number.parseFloat(draft.style.left)).toBeCloseTo(72.99, 2);
    expect(Number.parseFloat(draft.style.top)).toBeCloseTo(53.57, 2);
    expect(Number.parseFloat(draft.style.width)).toBeCloseTo(27.01, 2);
    expect(Number.parseFloat(draft.style.height)).toBeCloseTo(46.43, 2);
  });

  test("muestra las zonas ya delimitadas y excluye la que se está editando", () => {
    const zonas = [
      { id: 1, zona: "Zona norte", largo_inicio: 0, largo_fin: 4, ancho_inicio: 0, ancho_fin: 2 },
      { id: 2, zona: "Zona sur", largo_inicio: 4, largo_fin: 10, ancho_inicio: 0, ancho_fin: 2 },
    ];
    const { container } = render(
      <ZoneBoundsEditor dimensions={{ largo: 10, ancho: 5 }} zones={zonas} excludedZoneId={2} values={{ largo_inicio: "", largo_fin: "", ancho_inicio: "", ancho_fin: "" }} onChange={jest.fn()} />,
    );

    expect(container.querySelectorAll(".zone-bounds-existing")).toHaveLength(1);
    expect(screen.getAllByText("Zona norte")).toHaveLength(2);
    expect(screen.queryByText("Zona sur")).not.toBeInTheDocument();
    expect(screen.getByText(/si el rectángulo se traslapa con otra zona, no se podrá guardar/i)).toBeInTheDocument();
  });
});
