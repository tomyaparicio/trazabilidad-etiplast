import type { NextConfig } from "next";

/**
 * Rama `demo`: la copia de demostración de la tesis. Se ve desde la dirección del
 * sistema real, que le pasa los pedidos de la cuenta demo; por eso sus archivos
 * JS se piden con la dirección propia (allá hay otros, los de la otra versión).
 */
const nextConfig: NextConfig = {
  assetPrefix: process.env.DEMO_WEB_URL,
};

export default nextConfig;
