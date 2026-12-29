import { PaginaSkeleton } from "@/components/ui/pagina-skeleton"

export default function UsuariosLoading() {
  return <PaginaSkeleton titulo="Usuarios" buscador={false} filas={4} />
}
