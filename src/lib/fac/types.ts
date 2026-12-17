// src/lib/fac/types.ts
// Tipos del contrato de system_fac que usa sistema-rjd (subconjunto escrito a mano: el OpenAPI vive en el repo
// privado de system_fac y no se copia a este repo público).

/** Estado de un comprobante en system_fac. */
export type FacDocumentStatus =
  | "draft"
  | "signed"
  | "sent"
  | "accepted"
  | "observed"
  | "rejected"
  | "pending"
  | "voided";

export interface FacCustomer {
  doc_type: "1" | "6"; // 1 = DNI, 6 = RUC (catálogo 06)
  doc_number: string;
  name: string;
  address?: string;
  email?: string;
}

export interface FacItem {
  description: string;
  quantity: string;
  unit_price: string; // precio final por unidad (string decimal)
  unit: "ZZ" | "NIU"; // ZZ = servicio, NIU = bien
}

export interface FacDocumentPayload {
  company_ruc: string;
  series: string;
  customer?: FacCustomer;
  items: FacItem[];
  detraction?: { code: string; percentage: string };
  reference?: { id: string };
  note_reason?: string;
  note_description?: string;
  external_id: string;
}

/** Comprobante tal como lo devuelve GET /documents/{id} (solo los campos que se usan). */
export interface FacDocument {
  id: string;
  type: string;
  series: string;
  number: number;
  full_number: string;
  status: FacDocumentStatus;
  issue_date: string;
  totals: { payable_amount: string };
  sunat: {
    code: string | null;
    description: string | null;
    observations: { code: string; description: string }[];
  };
}

export interface FacVoidResult {
  method: "voided_communication" | "daily_summary" | "credit_note";
  document: FacDocument;
  credit_note: FacDocument | null;
}

export interface FacRucLookup {
  ruc: string;
  name: string;
  status: string;
  condition: string;
  active: boolean;
  habido: boolean;
  address: string | null;
  department: string | null;
  province: string | null;
  district: string | null;
  warnings: string[];
  registry_date: string | null;
}
