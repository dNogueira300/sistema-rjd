// src/lib/fac/config.ts
// Configuración de la integración con system_fac (solo servidor: el token nunca llega al navegador).
import "server-only";

import type { PayloadSettings } from "./payload";

export interface FacConfig extends PayloadSettings {
  apiUrl: string;
  token: string;
  invoiceCreditNoteSeries: string;
  receiptCreditNoteSeries: string;
  webhookSecret: string | null;
  accessClientId: string | null;
  accessClientSecret: string | null;
}

export class FacNotConfigured extends Error {}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new FacNotConfigured(`Falta la variable de entorno ${name} (facturación electrónica).`);
  }
  return value;
}

function optional(name: string, fallback: string | null = null): string | null {
  return process.env[name]?.trim() || fallback;
}

/** La facturación electrónica está configurada en este entorno. */
export function isFacEnabled(): boolean {
  return Boolean(process.env.FAC_API_URL?.trim() && process.env.FAC_API_TOKEN?.trim());
}

export function facConfig(): FacConfig {
  const apiUrl = required("FAC_API_URL").replace(/\/+$/, "");
  if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(apiUrl)) {
    throw new FacNotConfigured("FAC_API_URL debe usar https (http solo para localhost).");
  }

  return {
    apiUrl,
    token: required("FAC_API_TOKEN"),
    companyRuc: required("FAC_COMPANY_RUC"),
    invoiceSeries: optional("FAC_SERIES_INVOICE", "F001")!,
    receiptSeries: optional("FAC_SERIES_RECEIPT", "B001")!,
    invoiceCreditNoteSeries: optional("FAC_SERIES_INVOICE_CREDIT_NOTE", "FC01")!,
    receiptCreditNoteSeries: optional("FAC_SERIES_RECEIPT_CREDIT_NOTE", "BC01")!,
    // Establecimiento en la Amazonía con la exoneración de servicios activa en system_fac (D-059)
    servicesExempt: optional("FAC_SERVICES_EXEMPT", "false") === "true",
    webhookSecret: optional("FAC_WEBHOOK_SECRET"),
    accessClientId: optional("CF_ACCESS_CLIENT_ID"),
    accessClientSecret: optional("CF_ACCESS_CLIENT_SECRET"),
  };
}
