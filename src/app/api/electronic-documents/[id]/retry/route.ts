// src/app/api/electronic-documents/[id]/retry/route.ts
// Reintenta un comprobante que quedó sin respuesta de system_fac (misma Idempotency-Key: no se emite dos veces).
import { NextRequest, NextResponse } from "next/server";
import { facErrorResponse, requireAdmin, serializeDocument } from "@/lib/fac/http";
import { retryDocument } from "@/lib/fac/service";

export const maxDuration = 60;

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(_request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    return NextResponse.json({ document: serializeDocument(await retryDocument(id)) });
  } catch (error) {
    return facErrorResponse(error, "Error reintentando comprobante electrónico");
  }
}
