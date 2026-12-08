import { Router } from "express";

import { pool } from "../../db.js";
import { verificarToken } from "../../middleware/auth.js";

const router = Router();

const RUTA_IMAGEN_UBICACION = /^\/uploads\/dispositivos\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;

export function validarUbicacion(body = {}) {
  const datos = body && typeof body === "object" ? body : {};
  const { nombre, largo, ancho, altura } = datos;
  const medidas = [largo, ancho, altura].map(Number);
  if (!String(nombre || "").trim()) return { error: "El nombre de la ubicación es obligatorio" };
  if (medidas.some((valor) => !Number.isFinite(valor) || valor <= 0)) return { error: "Las medidas deben ser números mayores que cero" };
  if (String(nombre).trim().length > 255) return { error: "El nombre no puede superar 255 caracteres" };

  const descripcion = datos.descripcion == null ? "" : datos.descripcion;
  if (typeof descripcion !== "string") return { error: "La descripción debe ser texto" };
  if (descripcion.length > 500) return { error: "La descripción no puede superar 500 caracteres" };

  const imagen = (valor) => {
    if (valor == null || valor === "") return null;
    return typeof valor === "string" && RUTA_IMAGEN_UBICACION.test(valor) ? valor : false;
  };
  const imagePath = imagen(datos.image_path);
  const mapImagePath = imagen(datos.map_image_path);
  if (imagePath === false || mapImagePath === false) return { error: "La ruta de imagen no es válida" };

  return {
    nombre: String(nombre).trim(),
    largo: Math.round(medidas[0] * 100) / 100,
    ancho: Math.round(medidas[1] * 100) / 100,
    altura: Math.round(medidas[2] * 100) / 100,
    descripcion: descripcion.trim() || null,
    image_path: imagePath,
    map_image_path: mapImagePath,
  };
}

const TIPOS_ELEMENTO_PLANO = new Set(["cama", "mesa", "maceta", "pasillo", "ventilador"]);

function validarDistribucionPlano(value) {
  if (value === undefined || value === null) return { layout: null };
  let elements = value;
  if (typeof elements === "string") {
    try { elements = JSON.parse(elements); } catch { return { error: "La distribución del plano no tiene un formato válido" }; }
  }
  if (!Array.isArray(elements) || elements.length > 80) return { error: "La distribución admite hasta 80 elementos" };
  const layout = [];
  for (const [index, item] of elements.entries()) {
    if (!item || typeof item !== "object" || !TIPOS_ELEMENTO_PLANO.has(item.type)) return { error: `El elemento ${index + 1} del plano no es válido` };
    const x = Number(item.x);
    const y = Number(item.y);
    const width = Number(item.width);
    const height = Number(item.height);
    const rotation = Number(item.rotation || 0);
    if (![x, y, width, height, rotation].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 100.01 || y + height > 100.01) {
      return { error: `La posición o el tamaño del elemento ${index + 1} está fuera del plano` };
    }
    const label = String(item.label || "").trim();
    if (label.length > 60) return { error: "Los nombres de elementos del plano no pueden superar 60 caracteres" };
    layout.push({
      id: String(item.id || `element-${index + 1}`).slice(0, 100),
      type: item.type,
      label,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(width.toFixed(2)),
      height: Number(height.toFixed(2)),
      rotation: ((Math.round(rotation / 90) * 90) % 360 + 360) % 360,
    });
  }
  return { layout };
}

router.get("/", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM ubicacion ORDER BY id ASC");
    res.json(rows);
  } catch (error) {
    console.error("Error al consultar las ubicaciones:", error.message);
    res.status(500).json({ error: "No fue posible consultar las ubicaciones" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM ubicacion WHERE id = ?", [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Ubicación no encontrada" });
    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ error: "No fue posible consultar la ubicación" });
  }
});

router.post("/", verificarToken, async (req, res) => {
  const datos = validarUbicacion(req.body);
  if (datos.error) return res.status(400).json({ error: datos.error });
  const diseno = validarDistribucionPlano(req.body.map_layout);
  if (diseno.error) return res.status(400).json({ error: diseno.error });
  try {
    const [result] = await pool.query(
      "INSERT INTO ubicacion (nombre, largo, ancho, altura, descripcion, image_path, map_image_path, map_layout) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [datos.nombre, datos.largo, datos.ancho, datos.altura, datos.descripcion, datos.image_path, datos.map_image_path, diseno.layout === null ? null : JSON.stringify(diseno.layout)],
    );
    res.status(201).json({ id: result.insertId, ...datos });
  } catch (error) {
    console.error("Error al crear ubicación:", error.message);
    res.status(500).json({ error: "No fue posible crear la ubicación" });
  }
});

router.patch("/:id", verificarToken, async (req, res) => {
  const datos = validarUbicacion(req.body);
  if (datos.error) return res.status(400).json({ error: datos.error });
  const diseno = validarDistribucionPlano(req.body.map_layout);
  if (diseno.error) return res.status(400).json({ error: diseno.error });
  try {
    const [result] = await pool.query(
      "UPDATE ubicacion SET nombre = ?, largo = ?, ancho = ?, altura = ?, descripcion = ?, image_path = ?, map_image_path = ?, map_layout = COALESCE(?, map_layout) WHERE id = ?",
      [datos.nombre, datos.largo, datos.ancho, datos.altura, datos.descripcion, datos.image_path, datos.map_image_path, diseno.layout === null ? null : JSON.stringify(diseno.layout), req.params.id],
    );
    if (!result.affectedRows) return res.status(404).json({ error: "Ubicación no encontrada" });
    res.json({ id: Number(req.params.id), ...datos });
  } catch (error) {
    console.error("Error al actualizar ubicación:", error.message);
    res.status(500).json({ error: "No fue posible actualizar la ubicación" });
  }
});

router.delete("/:id", verificarToken, async (req, res) => {
  if (Number(req.params.id) === 1) return res.status(409).json({ error: "La ubicación principal no se puede eliminar" });
  try {
    const [[conteo]] = await pool.query(
      "SELECT (SELECT COUNT(*) FROM zona WHERE ubicacion_id = ?) AS zonas, (SELECT COUNT(*) FROM dispositivo d LEFT JOIN zona z ON z.id = d.zona_id WHERE COALESCE(d.ubicacion_id,z.ubicacion_id) = ?) AS nodos, (SELECT COUNT(*) FROM lecturas l JOIN dispositivo d ON d.id = l.dispositivo_id LEFT JOIN zona z ON z.id = d.zona_id WHERE COALESCE(d.ubicacion_id,z.ubicacion_id) = ?) AS lecturas",
      [req.params.id, req.params.id, req.params.id],
    );
    if (Number(conteo.zonas) > 0 || Number(conteo.nodos) > 0 || Number(conteo.lecturas) > 0) return res.status(409).json({ error: "No se puede eliminar una ubicación que tiene zonas, nodos o lecturas asociadas. El historial debe conservarse." });
    const [result] = await pool.query("DELETE FROM ubicacion WHERE id = ?", [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: "Ubicación no encontrada" });
    res.json({ message: "Ubicación eliminada correctamente" });
  } catch (error) {
    console.error("Error al eliminar ubicación:", error.message);
    res.status(500).json({ error: "No fue posible eliminar la ubicación" });
  }
});

export default router;
