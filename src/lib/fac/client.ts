// src/lib/fac/client.ts
// Cliente HTTP de system_fac (solo servidor). Bearer + Idempotency-Key en los POST, y las cabeceras del service
// token de Cloudflare Access si están configuradas. Los errores llegan en application/problem+json.
import "server-only";

import { facConfig } from "./config";
import type { FacDocument, FacDocumentPayload, FacRucLookup, FacVoidResult } from "./types";

export interface FacProblemError {
  field?: string | null;
  code?: string;
  message: string;
}

/** Error de system_fac (problem+json) o de red. `status` 0 = no hubo respuesta (red, timeout). */
export class FacApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null = null,
    public readonly errors: FacProblemError[] = [],
  ) {
    super(message);
  }

  /** No se sabe si system_fac procesó el pedido: hay que reintentar con la misma Idempotency-Key. */
  get isUncertain(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 429;
  }
}

const DEFAULT_TIMEOUT_MS = 30_000;

// Códigos de error de red de Node/undici traducidos para el usuario
const NETWORK_ERROR_TEXTS: Record<string, string> = {
  ENOTFOUND: "no se encontró el servidor (DNS)",
  EAI_AGAIN: "no se pudo resolver el nombre del servidor (DNS)",
  ECONNREFUSED: "el servidor rechazó la conexión",
  ECONNRESET: "la conexión se cortó",
  UND_ERR_SOCKET: "la conexión se cortó",
  EPIPE: "la conexión se cortó",
  ETIMEDOUT: "tiempo de espera agotado",
  UND_ERR_CONNECT_TIMEOUT: "tiempo de espera agotado al conectar",
  UND_ERR_HEADERS_TIMEOUT: "tiempo de espera agotado",
  EHOSTUNREACH: "servidor inalcanzable",
  ENETUNREACH: "red inalcanzable",
  CERT_HAS_EXPIRED: "el certificado TLS del servidor venció",
  DEPTH_ZERO_SELF_SIGNED_CERT: "el certificado TLS del servidor no es de confianza",
  SELF_SIGNED_CERT_IN_CHAIN: "el certificado TLS del servidor no es de confianza",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "no se pudo verificar el certificado TLS del servidor",
  ERR_TLS_CERT_ALTNAME_INVALID: "el certificado TLS no corresponde al servidor",
};

function errorCode(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const { code, errors } = value as { code?: unknown; errors?: unknown };
  if (typeof code === "string") return code;
  // AggregateError (varias direcciones IP): el código está en cada error
  return Array.isArray(errors) ? errorCode(errors[0]) : null;
}

/**
 * Motivo legible de un fallo de fetch (sin red, DNS, timeout, TLS). Nunca incluye el mensaje original, que puede
 * llevar la URL o el host; solo el código o el nombre del error.
 */
export function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return "error de red desconocido";
  if (error.name === "TimeoutError") return "tiempo de espera agotado";
  if (error.name === "AbortError") return "la solicitud fue cancelada";

  const code = errorCode(error.cause) ?? errorCode(error);
  if (code) return NETWORK_ERROR_TEXTS[code] ?? `error de red (${code})`;
  // fetch con redirect: "error" falla así ante un 3xx
  if (error.cause instanceof Error && /redirect/i.test(error.cause.message)) {
    return "el servidor respondió con una redirección";
  }
  return `error de red (${error.name})`;
}

async function request(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const config = facConfig();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${config.token}`);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (config.accessClientId && config.accessClientSecret) {
    headers.set("CF-Access-Client-Id", config.accessClientId);
    headers.set("CF-Access-Client-Secret", config.accessClientSecret);
  }

  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new FacApiError(`No se pudo conectar con el servicio de facturación: ${describeNetworkError(error)}.`, 0);
  }

  if (!response.ok) {
    throw await toError(response);
  }

  return response;
}

async function toError(response: Response): Promise<FacApiError> {
  let body: { detail?: string; title?: string; errors?: FacProblemError[] } = {};
  try {
    body = await response.json();
  } catch {
    // sin cuerpo JSON
  }

  const errors = Array.isArray(body.errors) ? body.errors : [];
  const message = errors.map((e) => e.message).join(" ") || body.detail || body.title || `Error ${response.status} del servicio de facturación.`;

  return new FacApiError(message, response.status, errors[0]?.code ?? null, errors);
}

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json()) as { data: T };
  return body.data;
}

/** POST /documents?sync=true: crea, firma y espera la respuesta de SUNAT (hasta ~25 s). */
export async function createDocument(payload: FacDocumentPayload, idempotencyKey: string): Promise<FacDocument> {
  const response = await request("/documents?sync=true", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(payload),
    timeoutMs: 45_000,
  });

  return json<FacDocument>(response);
}

export async function getDocument(id: string): Promise<FacDocument> {
  return json<FacDocument>(await request(`/documents/${encodeURIComponent(id)}`));
}

/** POST /documents/{id}/void: RA o RC dentro de plazo; con `creditNote`, nota de crédito 01 si está fuera de plazo. */
export async function voidDocument(
  id: string,
  body: { reason: string; credit_note?: boolean },
  idempotencyKey: string,
): Promise<FacVoidResult> {
  const response = await request(`/documents/${encodeURIComponent(id)}/void`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });

  return json<FacVoidResult>(response);
}

/** Descarga el PDF (a4 o ticket), el XML firmado o el CDR, tal como los entrega system_fac. */
export async function downloadFile(
  id: string,
  kind: "pdf" | "xml" | "cdr",
  format: "a4" | "ticket" = "a4",
): Promise<Response> {
  const query = kind === "pdf" ? `?format=${format}` : "";
  return request(`/documents/${encodeURIComponent(id)}/${kind}${query}`, { headers: { Accept: "*/*" } });
}

export async function lookupRuc(ruc: string): Promise<FacRucLookup> {
  return json<FacRucLookup>(await request(`/lookup/ruc/${encodeURIComponent(ruc)}`));
}
