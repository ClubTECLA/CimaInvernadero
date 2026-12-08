import { limitesRectanguloDesdePuntos, redimensionarLimitesZona, trasladarLimitesZona } from "./ZoneBoundsEditor";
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

  test("mueve la zona completa sin cambiar su tamaño y la mantiene dentro del sitio", () => {
    const values = { largo_inicio: "1.00", largo_fin: "5.00", ancho_inicio: "0.50", ancho_fin: "2.50" };
    expect(trasladarLimitesZona(values, { x: 2, y: 1 }, 10, 5)).toEqual({
      largo_inicio: "3.00", largo_fin: "7.00", ancho_inicio: "1.50", ancho_fin: "3.50",
    });
    expect(trasladarLimitesZona(values, { x: 20, y: 20 }, 10, 5)).toEqual({
      largo_inicio: "6.00", largo_fin: "10.00", ancho_inicio: "3.00", ancho_fin: "5.00",
    });
  });

  test("redimensiona desde una esquina y conserva un área mínima", () => {
    const values = { largo_inicio: "1.00", largo_fin: "5.00", ancho_inicio: "0.50", ancho_fin: "2.50" };
    expect(redimensionarLimitesZona(values, "nw", { x: 2, y: 1 }, 10, 5)).toEqual({
      largo_inicio: "2.00", largo_fin: "5.00", ancho_inicio: "1.00", ancho_fin: "2.50",
    });
    expect(redimensionarLimitesZona(values, "nw", { x: 9, y: 4 }, 10, 5)).toEqual({
      largo_inicio: "4.99", largo_fin: "5.00", ancho_inicio: "2.49", ancho_fin: "2.50",
    });
  });

  test("convierte un arrastre sobre el plano a límites en metros", () => {
    const onChange = jest.fn();
    render(<ZoneBoundsEditor dimensions={{ largo: 10, ancho: 5 }} zones={[]} values={{ largo_inicio: "", largo_fin: "", ancho_inicio: "", ancho_fin: "" }} onChange={onChange} />);
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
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
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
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

  test("mueve el rectángulo desde su interior y actualiza los límites", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[]}
        values={{ largo_inicio: "1", largo_fin: "5", ancho_inicio: "0.5", ancho_fin: "2.5" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200 });

    fireEvent(container.querySelector("[data-zone-draft]"), pointerEvent("pointerdown", { pointerId: 2, isPrimary: true, button: 0, clientX: 100, clientY: 80 }));
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 2, clientX: 130, clientY: 100 }));
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 2, clientX: 130, clientY: 100 }));

    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "2.00", largo_fin: "6.00", ancho_inicio: "1.00", ancho_fin: "3.00",
    });
  });

  test("redimensiona la zona usando los controles de esquina", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[]}
        values={{ largo_inicio: "1", largo_fin: "5", ancho_inicio: "0.5", ancho_fin: "2.5" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200 });

    fireEvent(container.querySelector('[data-zone-handle="nw"]'), pointerEvent("pointerdown", { pointerId: 3, isPrimary: true, button: 0, clientX: 40, clientY: 40 }));
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 3, clientX: 70, clientY: 60 }));
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 3, clientX: 70, clientY: 60 }));

    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "2.00", largo_fin: "5.00", ancho_inicio: "1.00", ancho_fin: "2.50",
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

  test("muestra números en el plano, conserva los nombres en la leyenda y excluye la zona editada", () => {
    const zonas = [
      { id: 1, numero: 1, zona: "Zona norte", largo_inicio: 0, largo_fin: 4, ancho_inicio: 0, ancho_fin: 2 },
      { id: 2, numero: 2, zona: "Zona sur", largo_inicio: 4, largo_fin: 10, ancho_inicio: 0, ancho_fin: 2 },
    ];
    const { container } = render(
      <ZoneBoundsEditor dimensions={{ largo: 10, ancho: 5 }} zones={zonas} excludedZoneId={2} values={{ largo_inicio: "5", largo_fin: "9", ancho_inicio: "2", ancho_fin: "4" }} onChange={jest.fn()} zoneNumber={2} zoneName="Zona sur" />,
    );

    expect(container.querySelectorAll(".zone-bounds-existing")).toHaveLength(1);
    expect(container.querySelector(".zone-bounds-existing span")).toHaveTextContent("1");
    expect(container.querySelector(".zone-bounds-draft > span")).toHaveTextContent("2");
    expect(screen.getByText("1 · Zona norte")).toBeInTheDocument();
    expect(screen.queryByText("Zona sur")).not.toBeInTheDocument();
    expect(screen.getByText(/el plano detiene el rectángulo al llegar al límite/i)).toBeInTheDocument();
  });

  test("detiene el dibujo al llegar al límite de una zona vecina", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[{ id: 1, numero: 1, zona: "Zona norte", largo_inicio: 4, largo_fin: 8, ancho_inicio: 0, ancho_fin: 5 }]}
        values={{ largo_inicio: "", largo_fin: "", ancho_inicio: "", ancho_fin: "" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 });

    fireEvent(canvas, pointerEvent("pointerdown", { pointerId: 4, isPrimary: true, button: 0, clientX: 10, clientY: 10 }));
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 4, clientX: 90, clientY: 40 }));

    const preview = container.querySelector(".zone-bounds-draft");
    expect(preview).toHaveStyle({ left: "10%", width: "30%" });
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 4, clientX: 90, clientY: 40 }));
    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "1.00", largo_fin: "4.00", ancho_inicio: "1.00", ancho_fin: "4.00",
    });
  });

  test("detiene el movimiento al llegar a una zona vecina", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[{ id: 2, numero: 2, zona: "Zona sur", largo_inicio: 4, largo_fin: 8, ancho_inicio: 0, ancho_fin: 5 }]}
        values={{ largo_inicio: "0", largo_fin: "3", ancho_inicio: "1", ancho_fin: "3" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 });

    fireEvent(container.querySelector("[data-zone-draft]"), pointerEvent("pointerdown", { pointerId: 5, isPrimary: true, button: 0, clientX: 10, clientY: 20 }));
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 5, clientX: 80, clientY: 20 }));
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 5, clientX: 80, clientY: 20 }));

    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "1.00", largo_fin: "4.00", ancho_inicio: "1.00", ancho_fin: "3.00",
    });
  });

  test("detiene el redimensionado y la escritura manual antes de invadir otra zona", () => {
    const onChange = jest.fn();
    const { container } = render(
      <ZoneBoundsEditor
        dimensions={{ largo: 10, ancho: 5 }}
        zones={[{ id: 2, numero: 2, zona: "Zona vecina", largo_inicio: 3, largo_fin: 6, ancho_inicio: 0, ancho_fin: 5 }]}
        values={{ largo_inicio: "0", largo_fin: "3", ancho_inicio: "1", ancho_fin: "3" }}
        onChange={onChange}
      />,
    );
    const canvas = screen.getByRole("group", { name: /editor del plano/i });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 });

    fireEvent(container.querySelector('[data-zone-handle="e"]'), pointerEvent("pointerdown", { pointerId: 6, isPrimary: true, button: 0, clientX: 30, clientY: 20 }));
    fireEvent(canvas, pointerEvent("pointermove", { pointerId: 6, clientX: 70, clientY: 20 }));
    fireEvent(canvas, pointerEvent("pointerup", { pointerId: 6, clientX: 70, clientY: 20 }));
    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "0.00", largo_fin: "3.00", ancho_inicio: "1.00", ancho_fin: "3.00",
    });

    fireEvent.change(container.querySelector("#zone-largo_fin"), { target: { value: "8" } });
    expect(onChange).toHaveBeenLastCalledWith({
      largo_inicio: "0", largo_fin: "3.00", ancho_inicio: "1", ancho_fin: "3",
    });
  });
});
