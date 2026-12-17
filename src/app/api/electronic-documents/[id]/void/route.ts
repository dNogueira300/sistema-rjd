// src/app/api/electronic-documents/[id]/void/route.ts
// Anula una boleta o factura aceptada (baja o resumen diario en plazo; nota de crédito 01 fuera de plazo).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { facErrorResponse, requireAdmin, serializeDocument } from "@/lib/fac/http";
import { voidElectronicDocument } from "@/lib/fac/service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const voidSchema = z.object({
  // SUNAT admite hasta 100 caracteres en el motivo de baja
  reason: z.string().trim().min(3, "Escribe el motivo de la anulación").max(100, "Máximo 100 caracteres"),
  creditNote: z.boolean().default(false),
});

export async function POST(request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const input = voidSchema.parse(await request.json());
    const outcome = await voidElectronicDocument(
      id,
      { reason: input.reason.toUpperCase(), creditNote: input.creditNote },
      auth.userId,
    );

    return NextResponse.json(
      {
        method: outcome.method,
        document: serializeDocument(outcome.document),
        creditNote: outcome.creditNote ? serializeDocument(outcome.creditNote) : null,
      },
      { status: 202 },
    );
  } catch (error) {
    return facErrorResponse(error, "Error anulando comprobante electrónico");
  }
}
