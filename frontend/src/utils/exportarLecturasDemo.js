function aplicarEstiloEncabezado(row) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF315C45" } };
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
}

export async function descargarLecturasDemo({ lecturas, filtros }) {
  const moduloExcelJS = await import("exceljs/dist/exceljs.min.js");
  const ExcelJS = moduloExcelJS.default || moduloExcelJS;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Monitorin";
  workbook.created = new Date();

  const resumen = workbook.addWorksheet("Resumen");
  resumen.mergeCells("A1:B1");
  resumen.getCell("A1").value = "Resumen de lecturas";
  resumen.getCell("A1").font = { name: "Arial", size: 18, bold: true, color: { argb: "FF234A35" } };
  resumen.getRow(1).height = 32;
  resumen.addRow(["Fecha de exportación", workbook.created]);
  resumen.getCell("B2").numFmt = "dd/mm/yyyy hh:mm";
  resumen.addRow(["Origen de los datos", "Datos de demostración de Monitorin"]);
  resumen.addRow(["Lecturas exportadas", lecturas.length]);
  resumen.addRow(["Nota sobre los identificadores", "El número de muestra identifica la fila exportada; no es un ID persistido en la base de datos."]);
  resumen.addRow([]);
  resumen.addRow(["Filtros aplicados", "Selección"]);
  filtros.forEach(([nombre, valor]) => resumen.addRow([nombre, nombre.startsWith("Fecha") && valor ? new Date(valor) : valor]));
  [7].forEach((rowNumber) => aplicarEstiloEncabezado(resumen.getRow(rowNumber)));
  resumen.getColumn(1).width = 32;
  resumen.getColumn(2).width = 78;
  resumen.eachRow((row, index) => {
    row.alignment = { vertical: "middle", wrapText: true };
    row.height = Math.max(row.height || 20, index === 5 ? 38 : 20);
    if (index > 1 && index !== 7 && index % 2 === 0) {
      row.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F6E8" } }; });
    }
  });
  resumen.getCell("A7").font = { bold: true, color: { argb: "FFFFFFFF" } };
  resumen.getCell("B7").font = { bold: true, color: { argb: "FFFFFFFF" } };
  resumen.getCell("B13").numFmt = "dd/mm/yyyy hh:mm";
  resumen.getCell("B14").numFmt = "dd/mm/yyyy hh:mm";
  resumen.views = [{ state: "frozen", ySplit: 7 }];

  const hoja = workbook.addWorksheet("Lecturas", { properties: { defaultRowHeight: 20 } });
  const columnas = [
    "Ubicación", "Zona", "Nodo", "Sensor o punto", "Tipo de dato",
    "N.º de muestra", "Valor", "Unidad", "Batería (%)", "Fecha y hora",
    "Dimensiones del nodo (m)",
  ];
  const filas = lecturas.map((lectura, indice) => ([
    lectura.ubicacion || "Sin ubicación registrada",
    lectura.zona || "Sin zona asignada",
    lectura.dispositivo || "Sin nodo identificado",
    [lectura.sensor_nombre || lectura.sensor || "Sensor sin identificar", lectura.sensor_identificador].filter(Boolean).join(" · "),
    lectura.tipo_dato || "Sin tipo de dato",
    indice + 1,
    lectura.dato === null || lectura.dato === undefined || String(lectura.dato).trim() === "" ? null : Number(lectura.dato),
    lectura.unidad || "",
    lectura.tipo_alimentacion === "CORRIENTE_DIRECTA"
      ? "No aplica"
      : lectura.bateria_actual === null || lectura.bateria_actual === undefined || lectura.bateria_actual === ""
        ? null
        : Number(lectura.bateria_actual),
    new Date(lectura.created_at),
    [lectura.largo, lectura.ancho, lectura.altura].every((dimension) => Number.isFinite(Number(dimension)) && Number(dimension) > 0)
      ? `${Number(lectura.largo).toFixed(2)} × ${Number(lectura.ancho).toFixed(2)} × ${Number(lectura.altura).toFixed(2)}`
      : "Sin dato",
  ]));

  hoja.mergeCells("A1:K1");
  hoja.getCell("A1").value = "Historial de lecturas · datos de demostración";
  hoja.getCell("A1").font = { name: "Arial", size: 18, bold: true, color: { argb: "FF234A35" } };
  hoja.getRow(1).height = 32;
  hoja.addRow(["Fecha de exportación", workbook.created, "Lecturas exportadas", lecturas.length]);
  hoja.getCell("B2").numFmt = "dd/mm/yyyy hh:mm";
  hoja.getCell("D2").numFmt = "#,##0";
  hoja.addTable({
    name: "LecturasExportadas",
    ref: "A5",
    headerRow: true,
    totalsRow: false,
    style: { theme: "TableStyleMedium4", showRowStripes: true, showColumnStripes: false },
    columns: columnas.map((name) => ({ name, filterButton: true })),
    rows: filas,
  });
  hoja.views = [{ state: "frozen", ySplit: 5 }];
  aplicarEstiloEncabezado(hoja.getRow(5));
  [25, 22, 28, 34, 24, 16, 14, 12, 15, 22, 28].forEach((width, index) => { hoja.getColumn(index + 1).width = width; });
  filas.forEach((fila, indice) => {
    const row = hoja.getRow(indice + 6);
    row.alignment = { vertical: "middle" };
    row.font = { name: "Arial", size: 10, color: { argb: "FF24332A" } };
    row.getCell(6).numFmt = "0";
    row.getCell(7).numFmt = fila[7] === "%" ? "0.##" : fila[7] === "°C" ? "0.0" : fila[7] === "kPa" ? "0.00" : fila[7] === "lx" ? "#,##0" : "0.##";
    row.getCell(9).numFmt = "0.0\"%\"";
    row.getCell(10).numFmt = "dd/mm/yyyy hh:mm:ss";
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  const sello = new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
  enlace.href = url;
  enlace.download = `lecturas_monitorin_demo_${sello}.xlsx`;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
