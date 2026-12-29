/**
 * Prepara una foto en el navegador antes de subirla. Sale siempre como JPG.
 *
 * POR QUÉ: la foto de un celular pesa 3–8 MB y el proxy de Vercel corta en
 * 4,5 MB. Achicada a 1600 px de lado queda en ~0,5 MB: sube rápido con el wifi
 * de planta, se lee perfecto y ocupa poco en R2.
 */

const LADO_MAXIMO = 1600
const LADO_PERFIL = 900
const CALIDAD = 0.85

async function abrir(archivo: File): Promise<ImageBitmap> {
  try {
    // `from-image` respeta la orientación del celular (si no, sale acostada).
    return await createImageBitmap(archivo, { imageOrientation: "from-image" })
  } catch {
    throw new Error("No se pudo leer esa foto. Probá con otra (JPG o PNG).")
  }
}

/** Dibuja la imagen sobre un fondo liso y la devuelve en JPG. El fondo hace falta:
 *  un PNG con transparencia pasado a JPG quedaría negro. */
function dibujar(
  imagen: ImageBitmap, ancho: number, alto: number,
  x: number, y: number, w: number, h: number, fondo = "#fff",
): Promise<Blob> {
  const lienzo = document.createElement("canvas")
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext("2d")
  if (!ctx) throw new Error("No se pudo preparar la foto. Probá de nuevo.")
  ctx.fillStyle = fondo
  ctx.fillRect(0, 0, ancho, alto)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(imagen, x, y, w, h)

  return new Promise((resolver, fallar) => {
    lienzo.toBlob(
      (b) => (b ? resolver(b) : fallar(new Error("No se pudo preparar la foto. Probá de nuevo."))),
      "image/jpeg",
      CALIDAD,
    )
  })
}

export async function achicarFoto(archivo: File): Promise<Blob> {
  const imagen = await abrir(archivo)
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height))
  const ancho = Math.round(imagen.width * escala)
  const alto = Math.round(imagen.height * escala)
  try {
    return await dibujar(imagen, ancho, alto, 0, 0, ancho, alto)
  } finally {
    imagen.close()
  }
}

/** Mira una versión chiquita de la imagen. Las cuatro esquinas transparentes son
 *  la seña de un logo recortado; `claro` dice si ese logo es casi blanco. */
function mirar(imagen: ImageBitmap): { sinFondo: boolean; claro: boolean } {
  const lado = 32
  const lienzo = document.createElement("canvas")
  lienzo.width = lienzo.height = lado
  const ctx = lienzo.getContext("2d")
  if (!ctx) return { sinFondo: false, claro: false }
  ctx.drawImage(imagen, 0, 0, lado, lado)
  const { data } = ctx.getImageData(0, 0, lado, lado)
  const alfa = (x: number, y: number) => data[(y * lado + x) * 4 + 3]
  const sinFondo = [alfa(0, 0), alfa(lado - 1, 0), alfa(0, lado - 1), alfa(lado - 1, lado - 1)].every((a) => a < 128)

  let luz = 0
  let peso = 0
  for (let i = 0; i < data.length; i += 4) {
    luz += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * data[i + 3]
    peso += data[i + 3]
  }
  return { sinFondo, claro: peso > 0 && luz / peso > 215 }
}

/**
 * Foto de perfil de una marca. Se ve chica adentro de un círculo y en grande al
 * tocarla, así que tiene que servir para las dos cosas.
 *
 * Una foto se guarda ENTERA: el círculo la recorta al centro al mostrarla. Un
 * logo —alargado o sin fondo— se centra en un cuadrado, con aire para que entre
 * completo en el círculo: recortado no se leería el nombre. Va sobre blanco, o
 * sobre el azul de Etiplast si el logo es blanco y sin fondo (no se vería).
 */
export async function fotoDePerfil(archivo: File): Promise<Blob> {
  const imagen = await abrir(archivo)
  const { width: w, height: h } = imagen
  try {
    const { sinFondo, claro } = mirar(imagen)
    if (Math.max(w, h) / Math.min(w, h) <= 1.5 && !sinFondo) {
      const escala = Math.min(1, LADO_PERFIL / Math.max(w, h))
      const ancho = Math.round(w * escala)
      const alto = Math.round(h * escala)
      return await dibujar(imagen, ancho, alto, 0, 0, ancho, alto)
    }
    // El logo se mide por la diagonal: es lo que tiene que entrar en el círculo.
    const escala = (LADO_PERFIL * 0.9) / Math.hypot(w, h)
    const ancho = w * escala
    const alto = h * escala
    const azul = getComputedStyle(document.documentElement).getPropertyValue("--color-brand").trim()
    return await dibujar(
      imagen, LADO_PERFIL, LADO_PERFIL,
      (LADO_PERFIL - ancho) / 2, (LADO_PERFIL - alto) / 2, ancho, alto,
      sinFondo && claro ? azul || undefined : undefined,
    )
  } finally {
    imagen.close()
  }
}
