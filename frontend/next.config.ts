import type { NextConfig } from "next";

/**
 * La copia de demostración (la de la tesis), que se publica aparte.
 *
 * Con la cuenta demo, esta misma dirección muestra esa copia: se reconoce por la
 * marca de su sesión (ver `lib/api/sesion.ts`), que ninguna sesión real tiene.
 * Entrar y los archivos de esta versión quedan siempre acá. Sin la variable no
 * hay desvío y todo funciona como siempre.
 */
const COPIA_DEMO = process.env.DEMO_WEB_URL;
const SESION_DEMO = [{ type: "cookie" as const, key: "auth-token", value: "demo_.+" }];

const nextConfig: NextConfig = {
  // POR QUÉ: al subir una versión nueva, Vercel renombra los archivos JS del
  // sistema. La pestaña que quedó abierta con la versión vieja los sigue
  // pidiendo con el nombre anterior → 404 → "Error crítico".
  // Con `deploymentId`, cada pedido de archivo viaja firmado con la versión que
  // tiene esa pestaña (`?dpl=`) y Vercel le sigue sirviendo SU versión.
  // OJO: además hay que activar "Skew Protection" en el panel de Vercel; sin
  // eso Vercel ignora el `?dpl=` (esta línea no rompe nada, pero no alcanza).
  // En local la variable no existe y queda `undefined`, que es válido.
  deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
  rewrites: async () => ({
    beforeFiles: COPIA_DEMO
      ? [
          { source: "/", has: SESION_DEMO, destination: `${COPIA_DEMO}/` },
          {
            source: "/:ruta((?!_next/static/|login|api/auth/login).+)",
            has: SESION_DEMO,
            destination: `${COPIA_DEMO}/:ruta`,
          },
        ]
      : [],
    afterFiles: [],
    fallback: [],
  }),
};

export default nextConfig;
