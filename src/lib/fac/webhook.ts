// src/lib/fac/webhook.ts
// Firma de los webhooks de system_fac: X-Signature: t=<unix>,v1=<hex(HMAC-SHA256(secreto, "<t>.<cuerpo>"))>.
// Se valida sobre el cuerpo crudo (sin volver a serializarlo) y se descartan firmas de más de 5 minutos.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function signWebhook(secret: string, body: string, timestamp: number): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** true si alguna firma v1 de la cabecera corresponde al cuerpo y su marca de tiempo está dentro de la tolerancia. */
export function verifyWebhookSignature(
  secret: string,
  header: string | null,
  body: string,
  nowSeconds: number,
  tolerance = SIGNATURE_TOLERANCE_SECONDS,
): boolean {
  if (!header || !secret) return false;

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(",")) {
    const [key, ...rest] = part.trim().split("=");
    const value = rest.join("=");
    if (key === "t" && /^\d+$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && value !== "") signatures.push(value);
  }

  if (timestamp === null || signatures.length === 0 || Math.abs(nowSeconds - timestamp) > tolerance) {
    return false;
  }

  const expected = Buffer.from(signWebhook(secret, body, timestamp), "utf8");

  return signatures.some((signature) => {
    const given = Buffer.from(signature, "utf8");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface FacWebhookEvent {
  id: string;
  event: string;
  api_version?: string;
  created_at?: string;
  data?: { id?: string };
}

/** Evento de comprobante con el id de system_fac; null si el cuerpo no tiene esa forma (se ignora). */
export function parseDocumentEvent(body: string): { event: string; facId: string } | null {
  let parsed: FacWebhookEvent;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }

  if (typeof parsed?.event !== "string" || !parsed.event.startsWith("document.")) return null;
  if (typeof parsed.data?.id !== "string" || parsed.data.id === "") return null;

  return { event: parsed.event, facId: parsed.data.id };
}
