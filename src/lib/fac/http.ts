// src/lib/fac/http.ts
// Ayudas para las rutas de API de facturación electrónica (solo administradores).
import "server-only";

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { FacApiError } from "./client";
import { FacNotConfigured } from "./config";
import { IssueError } from "./service";

/** Sesión de un administrador, o la respuesta 401/403. */
export async function requireAdmin(): Promise<{ userId: string } | NextResponse> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (session.user.role !== "ADMINISTRADOR") {
    return NextResponse.json({ error: "Permisos insuficientes" }, { status: 403 });
  }
  return { userId: session.user.id };
}

/** Convierte los errores de la integración en respuestas JSON para la interfaz (sin detalles internos). */
export function facErrorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof IssueError) {
    return NextResponse.json(
      error.code ? { error: error.message, code: error.code } : { error: error.message },
      { status: error.status },
    );
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json({ error: "Datos inválidos", details: error.issues }, { status: 400 });
  }
  if (error instanceof FacNotConfigured) {
    console.error(`${context}: ${error.message}`);
    return NextResponse.json({ error: "La facturación electrónica no está configurada." }, { status: 503 });
  }
  if (error instanceof FacApiError) {
    const status = error.status === 404 ? 404 : error.isUncertain ? 503 : 422;
    return NextResponse.json({ error: error.message, code: error.code }, { status });
  }

  console.error(`${context}:`, error);
  return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
}

/** Lo que la interfaz necesita de un comprobante (sin el cuerpo enviado ni la Idempotency-Key). */
export function serializeDocument(document: {
  id: string;
  kind: string;
  status: string;
  facId: string | null;
  fullNumber: string | null;
  totalAmount: { toFixed(digits: number): string };
  customerDocType: string | null;
  customerDocNumber: string | null;
  customerName: string | null;
  detractionCode: string | null;
  sunatCode: string | null;
  sunatDescription: string | null;
  errorMessage: string | null;
  referenceId: string | null;
  voidRequestedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: document.id,
    kind: document.kind,
    status: document.status,
    issued: document.facId !== null,
    fullNumber: document.fullNumber,
    totalAmount: document.totalAmount.toFixed(2),
    customerDocType: document.customerDocType,
    customerDocNumber: document.customerDocNumber,
    customerName: document.customerName,
    detractionCode: document.detractionCode,
    sunatCode: document.sunatCode,
    sunatDescription: document.sunatDescription,
    errorMessage: document.errorMessage,
    referenceId: document.referenceId,
    voidRequestedAt: document.voidRequestedAt,
    createdAt: document.createdAt,
  };
}
