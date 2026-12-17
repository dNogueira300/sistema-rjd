// src/lib/fac/service.ts
// Emisión de boletas y facturas de un equipo con system_fac (solo servidor).
//
// Orden seguro ante caídas: 1) se guarda el pedido (ElectronicDocument «requested») con su Idempotency-Key y su
// external_id; 2) se llama a system_fac; 3) se guarda la respuesta. Si la llamada falla sin respuesta segura, el
// pedido queda «requested» y un reintento manda exactamente el mismo cuerpo con la misma clave: system_fac devuelve
// el mismo comprobante y nunca emite dos.
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { Prisma, type ElectronicDocument } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { centsToDecimalString, toCents } from "@/lib/money";
import { createDocument, FacApiError, voidDocument } from "./client";
import { facConfig } from "./config";
import { buildDocumentPayload, PayloadError, type CustomerInput, type ElectronicKind, type ItemInput } from "./payload";
import { canVoid, findLiveDocument } from "./status";
import type { FacDocument, FacDocumentPayload, FacVoidResult } from "./types";

export class IssueError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null = null,
  ) {
    super(message);
  }
}

/** Boleta o factura vigente del equipo (emitida o en curso y no anulada), o null. */
export async function liveDocumentFor(equipmentId: string): Promise<ElectronicDocument | null> {
  const documents = await prisma.electronicDocument.findMany({ where: { equipmentId } });
  return findLiveDocument(documents) ?? null;
}

/** Motivo para rechazar un cambio de pagos o la cancelación de un equipo con comprobante vigente. */
export function liveDocumentMessage(document: ElectronicDocument, action: string): string {
  const label = document.kind === "INVOICE" ? "la factura" : "la boleta";
  const number = document.fullNumber ?? "(en curso)";
  return `No se puede ${action}: el equipo tiene ${label} ${number}. Anúlala primero desde «Comprobante electrónico».`;
}

export interface IssueInput {
  kind: ElectronicKind;
  customer: CustomerInput;
  items: ItemInput[];
}

/** Total del servicio y cuánto se pagó, en céntimos (los pagos guardan Float). */
export function paymentSummary(payments: { totalAmount: number; advanceAmount: number }[]): { totalCents: number; paidCents: number } {
  if (payments.length === 0) return { totalCents: 0, paidCents: 0 };

  // Todos los registros de pago de un equipo repiten el total del servicio; cada uno guarda lo pagado en esa vez
  const totalCents = toCents(payments[0].totalAmount);
  const paidCents = payments.reduce((sum, p) => sum + toCents(p.advanceAmount), 0);

  return { totalCents, paidCents };
}

export async function issueForEquipment(equipmentId: string, input: IssueInput, userId: string): Promise<ElectronicDocument> {
  const equipment = await prisma.equipment.findUnique({
    where: { id: equipmentId },
    include: { customer: true, payments: { orderBy: { paymentDate: "asc" } }, electronicDocuments: true },
  });

  if (!equipment) throw new IssueError("Equipo no encontrado", 404);
  if (equipment.status === "CANCELLED") throw new IssueError("El equipo está cancelado.", 409);

  const pending = equipment.electronicDocuments.find((d) => d.status === "requested");
  if (pending) return retryDocument(pending.id);

  const active = findLiveDocument(equipment.electronicDocuments);
  if (active) {
    throw new IssueError(`El equipo ya tiene el comprobante ${active.fullNumber ?? "en curso"}: anúlalo antes de emitir otro.`, 409);
  }

  const { totalCents, paidCents } = paymentSummary(equipment.payments);
  if (totalCents <= 0) throw new IssueError("El equipo no tiene un pago registrado.", 409);
  if (paidCents < totalCents) {
    throw new IssueError(
      `Falta cobrar S/ ${centsToDecimalString(totalCents - paidCents)}: la boleta o factura se emite con el pago final.`,
      409,
    );
  }

  const config = facConfig();
  const attempt = equipment.electronicDocuments.length + 1;
  const externalId = `rjd-${equipment.code}-${attempt}`;

  let built;
  try {
    built = buildDocumentPayload({
      kind: input.kind,
      customer: input.customer,
      items: input.items,
      expectedTotalCents: totalCents,
      externalId,
      settings: config,
    });
  } catch (error) {
    if (error instanceof PayloadError) throw new IssueError(error.message, 422);
    throw error;
  }

  // Completa en la ficha del cliente los documentos y la dirección que faltaban (no cambia el nombre: una factura
  // puede ir a la empresa del cliente)
  const ruc = input.customer.ruc?.replace(/\D/g, "") || null;
  const dni = input.customer.dni?.replace(/\D/g, "") || null;
  await prisma.customer.update({
    where: { id: equipment.customerId },
    data: {
      ...(!equipment.customer.ruc && ruc ? { ruc } : {}),
      ...(!equipment.customer.dni && dni ? { dni } : {}),
      ...(!equipment.customer.address && input.customer.address?.trim() ? { address: input.customer.address.trim() } : {}),
      ...(!equipment.customer.email && input.customer.email?.trim() ? { email: input.customer.email.trim() } : {}),
    },
  });

  const document = await prisma.electronicDocument.create({
    data: {
      equipmentId: equipment.id,
      kind: input.kind,
      status: "requested",
      externalId,
      idempotencyKey: randomUUID(),
      requestPayload: built.payload as unknown as Prisma.InputJsonValue,
      totalAmount: new Prisma.Decimal(centsToDecimalString(built.totalCents)),
      customerDocType: built.customer?.doc_type ?? null,
      customerDocNumber: built.customer?.doc_number ?? null,
      customerName: built.customer?.name ?? "CLIENTES VARIOS",
      detractionCode: built.detraction?.code ?? null,
      detractionPercentage: built.detraction ? new Prisma.Decimal(built.detraction.percentage) : null,
      createdBy: userId,
    },
  });

  await prisma.payment.updateMany({ where: { equipmentId: equipment.id }, data: { voucherType: input.kind } });

  return send(document);
}

/** Reenvía un pedido sin respuesta segura con el mismo cuerpo y la misma Idempotency-Key. */
export async function retryDocument(id: string): Promise<ElectronicDocument> {
  const document = await prisma.electronicDocument.findUnique({ where: { id } });
  if (!document) throw new IssueError("Comprobante no encontrado", 404);
  if (document.status !== "requested") {
    throw new IssueError("Solo se reintenta un comprobante que quedó sin respuesta.", 409);
  }

  return send(document);
}

async function send(document: ElectronicDocument): Promise<ElectronicDocument> {
  try {
    const result = await createDocument(document.requestPayload as unknown as FacDocumentPayload, document.idempotencyKey);
    return applyFacDocument(document.id, result);
  } catch (error) {
    if (!(error instanceof FacApiError)) throw error;

    // 409 external_id repetido: system_fac ya lo emitió con un pedido anterior (p. ej. la clave venció)
    const status = error.isUncertain ? "requested" : "failed";
    await prisma.electronicDocument.update({
      where: { id: document.id },
      data: { status, errorMessage: error.message.slice(0, 1000) },
    });

    throw new IssueError(
      error.isUncertain
        ? `El servicio de facturación no respondió (${error.message}). Reintenta: no se emitirá dos veces.`
        : error.message,
      error.isUncertain ? 503 : 422,
    );
  }
}

/** Guarda en el comprobante local lo que devolvió system_fac. */
export async function applyFacDocument(id: string, fac: FacDocument): Promise<ElectronicDocument> {
  return prisma.electronicDocument.update({
    where: { id },
    data: {
      facId: fac.id,
      status: fac.status,
      series: fac.series,
      number: fac.number,
      fullNumber: fac.full_number,
      sunatCode: fac.sunat?.code ?? null,
      sunatDescription: fac.sunat?.description ?? null,
      errorMessage: null,
    },
  });
}

export interface VoidInput {
  reason: string;
  /** Fuera del plazo de baja: emitir una nota de crédito con motivo 01 por el total. */
  creditNote: boolean;
}

export interface VoidOutcome {
  method: FacVoidResult["method"];
  document: ElectronicDocument;
  creditNote: ElectronicDocument | null;
}

/**
 * Idempotency-Key de una anulación: la misma para el mismo comprobante, motivo y vía, así un reintento tras una
 * caída repite la respuesta de system_fac en vez de pedir otra anulación.
 */
export function voidIdempotencyKey(documentId: string, input: VoidInput): string {
  const hex = createHash("sha256").update(`void:${documentId}:${input.creditNote ? 1 : 0}:${input.reason}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Anula una boleta o factura aceptada: system_fac elige la comunicación de baja o el resumen diario dentro del
 * plazo; fuera de plazo responde 409 requires_credit_note y, con creditNote, emite una nota de crédito 01.
 */
export async function voidElectronicDocument(id: string, input: VoidInput, userId: string): Promise<VoidOutcome> {
  const document = await prisma.electronicDocument.findUnique({ where: { id } });
  if (!document) throw new IssueError("Comprobante no encontrado", 404);
  if (!document.facId) throw new IssueError("El comprobante no llegó a emitirse: no hay nada que anular.", 409);

  const siblings = await prisma.electronicDocument.findMany({ where: { equipmentId: document.equipmentId } });
  if (!canVoid(document, siblings)) {
    throw new IssueError(
      document.status === "voided"
        ? "El comprobante ya está anulado."
        : "Solo se anula una boleta o factura aceptada por SUNAT y sin otra nota de crédito en curso.",
      409,
    );
  }

  await prisma.electronicDocument.update({ where: { id }, data: { voidRequestedAt: new Date() } });

  let result: FacVoidResult;
  try {
    result = await voidDocument(
      document.facId,
      { reason: input.reason, ...(input.creditNote ? { credit_note: true } : {}) },
      voidIdempotencyKey(id, input),
    );
  } catch (error) {
    if (!(error instanceof FacApiError)) throw error;

    if (error.isUncertain) {
      throw new IssueError(
        `El servicio de facturación no respondió (${error.message}). Reintenta con el mismo motivo: no se anulará dos veces.`,
        503,
      );
    }

    // system_fac no hizo nada: se quita la marca de anulación en curso
    await prisma.electronicDocument.update({ where: { id }, data: { voidRequestedAt: null } });
    throw new IssueError(error.message, error.status === 409 ? 409 : 422, error.code);
  }

  const updated = await applyFacDocument(id, result.document);
  const creditNote = result.credit_note ? await saveCreditNote(document, result.credit_note, input, userId) : null;

  return { method: result.method, document: updated, creditNote };
}

async function saveCreditNote(
  original: ElectronicDocument,
  fac: FacDocument,
  input: VoidInput,
  userId: string,
): Promise<ElectronicDocument> {
  const data = {
    status: fac.status,
    series: fac.series,
    number: fac.number,
    fullNumber: fac.full_number,
    sunatCode: fac.sunat?.code ?? null,
    sunatDescription: fac.sunat?.description ?? null,
  };

  // Un reintento recibe la misma nota (misma Idempotency-Key): se actualiza la fila en vez de crear otra
  return prisma.electronicDocument.upsert({
    where: { facId: fac.id },
    update: data,
    create: {
      ...data,
      facId: fac.id,
      equipmentId: original.equipmentId,
      kind: "CREDIT_NOTE",
      externalId: `${original.externalId}-nc-${fac.id}`,
      idempotencyKey: voidIdempotencyKey(original.id, input),
      requestPayload: { reason: input.reason, credit_note: true } as Prisma.InputJsonValue,
      totalAmount: original.totalAmount,
      customerDocType: original.customerDocType,
      customerDocNumber: original.customerDocNumber,
      customerName: original.customerName,
      referenceId: original.id,
      createdBy: userId,
    },
  });
}
