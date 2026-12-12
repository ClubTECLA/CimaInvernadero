import { descargarBlob } from "./descargarBlob";

describe("descargarBlob", () => {
  const createObjectURLOriginal = URL.createObjectURL;
  const revokeObjectURLOriginal = URL.revokeObjectURL;

  beforeEach(() => {
    jest.useFakeTimers();
    URL.createObjectURL = jest.fn(() => "blob:archivo-test");
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    HTMLAnchorElement.prototype.click.mockRestore();
    if (createObjectURLOriginal) URL.createObjectURL = createObjectURLOriginal;
    else delete URL.createObjectURL;
    if (revokeObjectURLOriginal) URL.revokeObjectURL = revokeObjectURLOriginal;
    else delete URL.revokeObjectURL;
  });

  it("mantiene la URL del archivo hasta que el navegador inicia la descarga", () => {
    descargarBlob(new Blob(["contenido"]), "lecturas.xlsx");

    const enlace = document.querySelector('a[download="lecturas.xlsx"]');
    expect(enlace).toBeInTheDocument();
    expect(enlace.href).toBe("blob:archivo-test");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    jest.advanceTimersByTime(30_000);

    expect(enlace).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:archivo-test");
  });
});
