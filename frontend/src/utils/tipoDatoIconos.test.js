import { iconoPredeterminadoTipoDato, iconoTipoDato } from "./tipoDatoIconos";

test("el símbolo elegido se conserva aunque el nombre de la variable sea distinto", () => {
  expect(iconoTipoDato("sun", "Temperatura")).toBe(iconoTipoDato("sun"));
});

test.each([
  ["Temperatura", "thermometer"],
  ["Humedad del sustrato", "leaf"],
  ["Iluminancia", "sun"],
  ["Dióxido de carbono", "cloud"],
  ["VPD", "wind"],
  ["Humedad", "droplet"],
])("usa símbolo predeterminado compatible para %s", (nombre, esperado) => {
  expect(iconoPredeterminadoTipoDato(nombre)).toBe(esperado);
});

test("un símbolo desconocido conserva un icono seguro de respaldo", () => {
  expect(iconoTipoDato("no-existe")).toBeTruthy();
});
