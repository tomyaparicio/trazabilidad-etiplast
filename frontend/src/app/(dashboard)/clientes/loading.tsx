import { PaginaSkeleton } from "@/components/ui/pagina-skeleton"

export default function ClientesLoading() {
  return <PaginaSkeleton titulo="Clientes" subtitulo="Marcas, datos fiscales y productos configurados en un solo lugar." botones={2} tarjetas={3} buscadorPrimero />
}
