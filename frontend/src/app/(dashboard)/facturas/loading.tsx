import { PaginaSkeleton } from "@/components/ui/pagina-skeleton"

export default function FacturasLoading() {
  return <PaginaSkeleton titulo="Facturas" subtitulo="Lo facturado alimenta los números del panel Administrativo." tarjetas={3} />
}
