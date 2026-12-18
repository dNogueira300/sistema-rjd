// src/lib/fac/form.ts
// Ayudas puras del formulario de emisión (se usan en el navegador): importes escritos a mano, subtotales en
// céntimos (sin floats) y textos de la interfaz para los códigos de system_fac.
import type { FacRucLookup } from "./types";

/** Unidad de medida del catálogo 03 que se envía a system_fac, con su nombre en la interfaz. */
export type ItemUnit = "ZZ" | "NIU";

export const UNIT_LABELS: Record<ItemUnit, string> = {
  ZZ: "Servicio",
  NIU: "Producto",
};

/** Céntimos de un importe escrito en el formulario («120», «120.5», «120,50»); null si no es válido. */
export function parseCents(value: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

/** Subtotal de una línea en céntimos (cantidad entera × precio unitario); null si algún dato no es válido. */
export function itemSubtotalCents(item: { quantity: string; unitPrice: string }): number | null {
  const cents = parseCents(item.unitPrice);
  if (cents === null || !/^\d+$/.test(item.quantity.trim())) return null;
  const quantity = Number(item.quantity);
  return quantity > 0 ? cents * quantity : null;
}

/** Suma de las líneas en céntimos; null si alguna línea no es válida. */
export function itemsTotalCents(items: Array<{ quantity: string; unitPrice: string }>): number | null {
  let sum = 0;
  for (const item of items) {
    const subtotal = itemSubtotalCents(item);
    if (subtotal === null) return null;
    sum += subtotal;
  }
  return sum;
}

export interface RucNotice {
  /** El contribuyente no está ACTIVO o no está HABIDO. */
  alert: boolean;
  status: { label: string; ok: boolean };
  condition: { label: string; ok: boolean };
}

/** Estado y condición del contribuyente para mostrarlos con su color (ACTIVO / HABIDO en verde). */
export function rucNotice(found: Pick<FacRucLookup, "status" | "condition" | "active" | "habido">): RucNotice {
  return {
    alert: !found.active || !found.habido,
    status: { label: found.status || "—", ok: found.active },
    condition: { label: found.condition || "—", ok: found.habido },
  };
}
