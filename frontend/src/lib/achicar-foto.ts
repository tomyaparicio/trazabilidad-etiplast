/**
 * Achica una foto en el navegador antes de subirla.
 *
 * POR QUÉ: la foto de un celular pesa 3–8 MB y el proxy de Vercel corta en
 * 4,5 MB. Achicada a 1600 px de lado queda en ~0,5 MB: sube rápido con el wifi
 * de planta, se lee perfecto y ocupa poco en R2. Sale siempre como JPG.
 */

const LADO_MAXIMO = 1600
const CALIDAD = 0.85

export async function achicarFoto(archivo: File): Promise<Blob> {
  let imagen: ImageBitmap
  try {
    // `from-image` respeta la orientación del celular (si no, sale acostada).
    imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" })
  } catch {
    throw new Error("No se pudo leer esa foto. Probá con otra (JPG o PNG).")
  }

  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height))
  const ancho = Math.round(imagen.width * escala)
  const alto = Math.round(imagen.height * escala)

  const lienzo = document.createElement("canvas")
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext("2d")
  if (!ctx) throw new Error("No se pudo preparar la foto. Probá de nuevo.")
  // Fondo blanco: un PNG con transparencia pasado a JPG quedaría negro.
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, ancho, alto)
  ctx.drawImage(imagen, 0, 0, ancho, alto)
  imagen.close()

  return new Promise((resolver, fallar) => {
    lienzo.toBlob(
      (b) => (b ? resolver(b) : fallar(new Error("No se pudo preparar la foto. Probá de nuevo."))),
      "image/jpeg",
      CALIDAD,
    )
  })
}
