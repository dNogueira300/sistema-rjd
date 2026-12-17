// src/lib/fac/payload.ts
// Arma el cuerpo de POST /documents de system_fac para el servicio técnico de un equipo, con las reglas del piloto
// (decididas por el dueño, 17/12/2026):
// - La boleta o factura se emite una sola vez, al terminar el servicio y recibir el pago final, por el total.
// - Boleta: sin documento del cliente hasta S/ 700.00; de más de S/ 700 exige DNI (o RUC).
// - Factura: exige un RUC válido y la razón social.
// - Detracción (SPOT, código 020, 12 %): solo factura de un servicio GRAVADO por más de S/ 700. En la Amazonía el
//   servicio va exonerado (Ley 27037) y no lleva detracción; la venta de bienes nunca la lleva.
// Funciones puras: sin acceso a la BD ni a la red, para poder probarlas.

import { centsToDecimalString } from "@/lib/money";
import { isValidDni, isValidRuc } from "@/lib/peru-ids";
import type { FacCustomer, FacDocumentPayload, FacItem } from "./types";

export type ElectronicKind = "RECEIPT" | "INVOICE";

/** Tope de la boleta sin identificar al cliente, en céntimos (S/ 700.00). */
export const ANONYMOUS_RECEIPT_LIMIT_CENTS = 70000;

/** Umbral de la detracción de servicios del Anexo 3: más de S/ 700.00. */
export const DETRACTION_THRESHOLD_CENTS = 70000;

/** Mantenimiento y reparación de bienes muebles (catálogo 54, Anexo 3), 12 %. */
export const REPAIR_DETRACTION = { code: "020", percentage: "12.00" } as const;

export interface PayloadSettings {
  companyRuc: string;
  invoiceSeries: string;
  receiptSeries: string;
  /** El establecimiento exonera los servicios del IGV (Amazonía, Ley 27037): sin detracción. */
  servicesExempt: boolean;
}

export interface CustomerInput {
  name: string;
  ruc?: string | null;
  dni?: string | null;
  address?: string | null;
  email?: string | null;
}

export interface ItemInput {
  description: string;
  unit: "ZZ" | "NIU";
  quantity: number; // entero > 0
  unitPriceCents: number; // precio final por unidad
}

export interface BuiltPayload {
  payload: FacDocumentPayload;
  totalCents: number;
  detraction: { code: string; percentage: string } | null;
  customer: FacCustomer | null;
}

export class PayloadError extends Error {}

export function buildDocumentPayload(params: {
  kind: ElectronicKind;
  customer: CustomerInput;
  items: ItemInput[];
  expectedTotalCents: number;
  externalId: string;
  settings: PayloadSettings;
}): BuiltPayload {
  const { kind, customer, items, expectedTotalCents, externalId, settings } = params;

  if (items.length === 0) {
    throw new PayloadError("El comprobante necesita al menos un ítem.");
  }

  const facItems: FacItem[] = items.map((item, index) => {
    const description = item.description.trim();
    if (description.length === 0 || description.length > 500) {
      throw new PayloadError(`La descripción del ítem ${index + 1} debe tener entre 1 y 500 caracteres.`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new PayloadError(`La cantidad del ítem ${index + 1} debe ser un entero mayor que 0.`);
    }
    if (!Number.isSafeInteger(item.unitPriceCents) || item.unitPriceCents <= 0) {
      throw new PayloadError(`El precio del ítem ${index + 1} debe ser mayor que 0.`);
    }

    return {
      description: description.toUpperCase(),
      quantity: String(item.quantity),
      unit_price: centsToDecimalString(item.unitPriceCents),
      unit: item.unit,
    };
  });

  const totalCents = items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
  if (totalCents !== expectedTotalCents) {
    throw new PayloadError(
      `Los ítems suman S/ ${centsToDecimalString(totalCents)}, pero el servicio cuesta S/ ${centsToDecimalString(expectedTotalCents)}.`,
    );
  }

  const facCustomer = resolveCustomer(kind, customer, totalCents);
  const detraction = detractionFor(kind, items, totalCents, settings);

  const payload: FacDocumentPayload = {
    company_ruc: settings.companyRuc,
    series: kind === "INVOICE" ? settings.invoiceSeries : settings.receiptSeries,
    ...(facCustomer ? { customer: facCustomer } : {}),
    items: facItems,
    ...(detraction ? { detraction } : {}),
    external_id: externalId,
  };

  return { payload, totalCents, detraction, customer: facCustomer };
}

/**
 * Detracción: factura con algún servicio (ZZ) gravado y total de más de S/ 700. Sin servicios (solo bienes) o con
 * los servicios exonerados (Amazonía) no corresponde.
 */
export function detractionFor(
  kind: ElectronicKind,
  items: Pick<ItemInput, "unit">[],
  totalCents: number,
  settings: Pick<PayloadSettings, "servicesExempt">,
): { code: string; percentage: string } | null {
  if (kind !== "INVOICE" || settings.servicesExempt) return null;
  if (!items.some((item) => item.unit === "ZZ")) return null;
  if (totalCents <= DETRACTION_THRESHOLD_CENTS) return null;

  return { ...REPAIR_DETRACTION };
}

function resolveCustomer(kind: ElectronicKind, customer: CustomerInput, totalCents: number): FacCustomer | null {
  const name = customer.name.trim();
  const ruc = (customer.ruc ?? "").replace(/\D/g, "");
  const dni = (customer.dni ?? "").replace(/\D/g, "");
  const extra = {
    ...(customer.address?.trim() ? { address: customer.address.trim() } : {}),
    ...(customer.email?.trim() ? { email: customer.email.trim() } : {}),
  };

  if (kind === "INVOICE") {
    if (!isValidRuc(ruc)) {
      throw new PayloadError("La factura necesita el RUC del cliente (11 dígitos y dígito verificador válido).");
    }
    if (name.length === 0) {
      throw new PayloadError("La factura necesita la razón social del cliente.");
    }

    return { doc_type: "6", doc_number: ruc, name, ...extra };
  }

  // Boleta: con DNI si lo tiene; si no, con RUC; sin documento solo hasta S/ 700
  if (dni && isValidDni(dni) && name) {
    return { doc_type: "1", doc_number: dni, name, ...extra };
  }
  if (ruc && isValidRuc(ruc) && name) {
    return { doc_type: "6", doc_number: ruc, name, ...extra };
  }
  if (dni && !isValidDni(dni)) {
    throw new PayloadError("El DNI del cliente debe tener 8 dígitos.");
  }
  if (totalCents > ANONYMOUS_RECEIPT_LIMIT_CENTS) {
    throw new PayloadError("Una boleta de más de S/ 700 necesita el DNI y el nombre del cliente.");
  }

  return null; // «clientes varios»
}
