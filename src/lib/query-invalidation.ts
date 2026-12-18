// src/lib/query-invalidation.ts
// Consultas de TanStack Query que dependen de los pagos de un equipo. Se invalidan después de crear, editar o
// borrar un pago (también al cancelar un equipo, que borra sus pagos), para que la interfaz se actualice sola.
import type { QueryClient } from "@tanstack/react-query";

/** Claves que dependen de los pagos: listas de finanzas, equipos y el panel «Comprobante electrónico». */
export const PAYMENT_DEPENDENT_KEYS = [
  ["transactions"],
  ["finance-metrics"],
  ["equipments"],
  ["equipment"],
  // Prefijo de ["electronic-documents", equipmentId]: el botón «Emitir» depende de lo cobrado
  ["electronic-documents"],
] as const;

export function invalidatePaymentQueries(queryClient: QueryClient): Promise<void> {
  return Promise.all(
    PAYMENT_DEPENDENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey: [...queryKey] })),
  ).then(() => undefined);
}
