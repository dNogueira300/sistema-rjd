// src/lib/fac/status.ts
// Cuándo un equipo tiene un comprobante vigente (compartido por el servidor y el panel).

/** Estados de una boleta o factura emitida o en curso. */
export const ACTIVE_STATUSES = ["requested", "signed", "sent", "pending", "accepted", "observed"] as const;

/** Estados de una nota de crédito que ya anuló la operación. */
export const CREDITED_STATUSES = ["accepted", "observed"] as const;

/** Estados en los que SUNAT aceptó el comprobante y se puede anular. */
export const VOIDABLE_STATUSES = ["accepted", "observed"] as const;

export interface DocumentLike {
  id: string;
  kind: string;
  status: string;
  referenceId: string | null;
}

const includes = (list: readonly string[], value: string) => list.includes(value);

/** La nota de crédito que anuló este comprobante (aceptada por SUNAT), si la hay. */
export function creditNoteFor<T extends DocumentLike>(document: DocumentLike, documents: T[]): T | undefined {
  return documents.find(
    (d) => d.kind === "CREDIT_NOTE" && d.referenceId === document.id && includes(CREDITED_STATUSES, d.status),
  );
}

/**
 * La boleta o factura vigente del equipo: emitida o en curso, no anulada por baja (voided) ni por una nota de
 * crédito aceptada. Mientras exista, no se emite otra ni se tocan los pagos ni se cancela el equipo.
 */
export function findLiveDocument<T extends DocumentLike>(documents: T[]): T | undefined {
  return documents.find(
    (d) => d.kind !== "CREDIT_NOTE" && includes(ACTIVE_STATUSES, d.status) && !creditNoteFor(d, documents),
  );
}

/** Se puede pedir la anulación: aceptado por SUNAT, sin nota de crédito aceptada ni otra en curso. */
export function canVoid<T extends DocumentLike>(document: T, documents: T[]): boolean {
  if (document.kind === "CREDIT_NOTE" || !includes(VOIDABLE_STATUSES, document.status)) return false;

  return !documents.some(
    (d) => d.kind === "CREDIT_NOTE" && d.referenceId === document.id && includes(ACTIVE_STATUSES, d.status),
  );
}
