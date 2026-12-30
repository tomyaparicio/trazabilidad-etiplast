/**
 * Rama `demo`: la copia de demostración de la tesis. Sólo servidor.
 *
 * Acá TODA sesión es de demostración: hay un solo sistema detrás, el de la base
 * inventada, y la inteligencia artificial siempre pasa por el tope diario. No
 * depende de con qué cuenta ni por qué dirección se haya entrado.
 *
 * La marca adelante de la cookie es la que el sistema real reconoce para mostrar
 * esta copia desde su propia dirección.
 */

const DEMO = process.env.DEMO_API_URL || "http://localhost:8000"
/** Un JWT siempre empieza con «eyJ»: no se puede confundir con esto. */
const MARCA = "demo_"

export const COOKIE_SESION = "auth-token"

export type SesionWeb = { token: string; api: string; demo: true }

/** Dónde se comprueba el correo y la contraseña, y cómo se guarda la sesión. */
export function destinoDelLogin(): { api: string; cookie: (token: string) => string } {
  return { api: DEMO, cookie: (t) => MARCA + t }
}

export function leerSesion(cookie: string | undefined): SesionWeb | null {
  if (!cookie) return null
  return { token: cookie.startsWith(MARCA) ? cookie.slice(MARCA.length) : cookie, api: DEMO, demo: true }
}
