export function descargarBlob(blob, nombreArchivo) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreArchivo;
  enlace.hidden = true;
  document.body.appendChild(enlace);
  enlace.click();

  // Give browsers time to finish streaming Blob downloads before revoking the URL.
  window.setTimeout(() => {
    enlace.remove();
    URL.revokeObjectURL(url);
  }, 30_000);
}
