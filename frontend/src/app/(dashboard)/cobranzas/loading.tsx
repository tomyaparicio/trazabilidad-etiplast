import { PaginaSkeleton } from "@/components/ui/pagina-skeleton"

export default function CobranzasLoading() {
  return <PaginaSkeleton titulo="Cobranzas" subtitulo="Lo que entró de verdad, y lo que todavía es una promesa con fecha." tarjetas={4} />
}
