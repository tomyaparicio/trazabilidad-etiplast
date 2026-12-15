import { Suspense } from "react"
import { OrdenesTable } from "./_components/ordenes-table"

// Página sin fetch SSR — los datos se cargan desde el cliente.
// Suspense: la tabla lee `?buscar=` (useSearchParams).
export default function OrdenesPage() {
  return (
    <Suspense fallback={null}>
      <OrdenesTable initialOrdenes={[]} initialTotal={0} />
    </Suspense>
  )
}
