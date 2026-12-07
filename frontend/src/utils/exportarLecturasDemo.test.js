import ExcelJSNode from "exceljs";
import { descargarLecturasDemo } from "./exportarLecturasDemo";

describe("descargarLecturasDemo", () => {
  let blobOriginal;
  let createUrlOriginal;
  let revokeUrlOriginal;
  let blobExportado;
  let descarga;

  beforeEach(() => {
    blobOriginal = global.Blob;
    createUrlOriginal = URL.createObjectURL;
    revokeUrlOriginal = URL.revokeObjectURL;
    blobExportado = null;
    descarga = null;

    global.Blob = class BlobDePrueba {
      constructor(partes, opciones) {
        this.partes = partes;
        this.type = opciones?.type;
      }
    };
    URL.createObjectURL = jest.fn((blob) => {
      blobExportado = blob;
      return "blob:lecturas-test";
    });
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click() {
      descarga = { href: this.href, nombre: this.download };
    });
  });

  afterEach(() => {
    global.Blob = blobOriginal;
    if (createUrlOriginal) URL.createObjectURL = createUrlOriginal;
    else delete URL.createObjectURL;
    if (revokeUrlOriginal) URL.revokeObjectURL = revokeUrlOriginal;
    else delete URL.revokeObjectURL;
    HTMLAnchorElement.prototype.click.mockRestore();
  });

  it("genera un XLSX con una tabla filtrable, números y fechas tipados", async () => {
    await descargarLecturasDemo({
      lecturas: [{
        ubicacion: "Invernadero",
        zona: "Zona norte",
        dispositivo: "Nodo 2",
        sensor_nombre: "Sensor #31021",
        sensor_identificador: "Punto 1",
        tipo_dato: "Temperatura",
        dato: "23.8",
        unidad: "°C",
        bateria_actual: 82,
        tipo_alimentacion: "BATERIA",
        created_at: "2026-12-06T18:20:00.000Z",
        largo: 1.2,
        ancho: 1.1,
        altura: 1,
      }],
      filtros: [
        ["Ubicación", "Invernadero"],
        ["Zona", "Zona norte"],
        ["Nodo", "Todos"],
        ["Sensor o punto", "Todos"],
        ["Tipo de dato", "Temperatura"],
        ["Fecha inicial", "2026-12-05T18:20"],
        ["Fecha final", "2026-12-06T18:20"],
      ],
    });

    expect(blobExportado).not.toBeNull();
    expect(blobExportado.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(descarga.nombre).toMatch(/^lecturas_monitorin_demo_.*\.xlsx$/);

    const workbook = new ExcelJSNode.Workbook();
    await workbook.xlsx.load(Buffer.from(blobExportado.partes[0]));
    const hoja = workbook.getWorksheet("Lecturas");
    const resumen = workbook.getWorksheet("Resumen");

    expect(hoja.getTable("LecturasExportadas")).toBeDefined();
    expect(hoja.getCell("A5").value).toBe("Ubicación");
    expect(hoja.getCell("F6").value).toBe(1);
    expect(hoja.getCell("G6").value).toBe(23.8);
    expect(hoja.getCell("I6").value).toBe(82);
    expect(hoja.getCell("J6").value).toBeInstanceOf(Date);
    expect(resumen.getCell("B10").value).toBe("Todos");
    expect(resumen.getCell("B12").value).toBe("Temperatura");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });
});
