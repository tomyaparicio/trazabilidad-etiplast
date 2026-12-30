/**
 * A qué sistema va cada sesión. Sólo servidor.
 *
 * La cuenta de demostración está publicada (instructivo de la tesis), así que
 * nunca puede tocar los datos de la empresa: entra por la misma dirección pero
 * va a otro backend, con su propia base inventada y su propia clave de firma.
 *
 * Su cookie lleva una marca adelante. Si algún día una ruta se olvida de pasar
 * por acá, le manda al sistema real una sesión que no vale: contesta 401 y no
 * muestra nada. El error posible siempre cae del lado seguro.
 */

const REAL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
/** Sin esta variable no hay demostración y todo funciona como siempre. */
const DEMO = process.env.DEMO_API_URL || ""
/** La del instructivo y la del operario del guion: las dos las crea `seed_demo.py`. */
const CUENTAS_DEMO = ["demo@etiplast.local", "operario@etiplast.local"]
/** Un JWT siempre empieza con «eyJ»: no se puede confundir con esto. */
const MARCA = "demo_"

export const COOKIE_SESION = "auth-token"

export type SesionWeb = { token: string; api: string; demo: boolean }

/** Dónde se comprueba el correo y la contraseña, y cómo se guarda la sesión. */
export function destinoDelLogin(email: unknown): { api: string; demo: boolean; cookie: (token: string) => string } {
  const demo = !!DEMO && typeof email === "string" && CUENTAS_DEMO.includes(email.trim().toLowerCase())
  return demo
    ? { api: DEMO, demo, cookie: (t) => MARCA + t }
    : { api: REAL, demo, cookie: (t) => t }
}

/** `null` = no hay sesión, o es de una demostración que ya se apagó. */
export function leerSesion(cookie: string | undefined): SesionWeb | null {
  if (!cookie) return null
  if (!cookie.startsWith(MARCA)) return { token: cookie, api: REAL, demo: false }
  return DEMO ? { token: cookie.slice(MARCA.length), api: DEMO, demo: true } : null
}

/** La IA gasta crédito de verdad y la clave de la demostración es pública. */
export const SIN_IA_EN_DEMO = "La lectura con inteligencia artificial está apagada en la demostración."
