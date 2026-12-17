// src/app/api/electronic-documents/[id]/refresh/route.ts
// Vuelve a leer el estado del comprobante en system_fac (p. ej. uno «pendiente» de respuesta de SUNAT).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDocument } from "@/lib/fac/client";
import { facErrorResponse, requireAdmin, serializeDocument } from "@/lib/fac/http";
import { applyFacDocument } from "@/lib/fac/service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(_request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const document = await prisma.electronicDocument.findUnique({ where: { id }, select: { facId: true } });
    if (!document) {
      return NextResponse.json({ error: "Comprobante no encontrado" }, { status: 404 });
    }
    if (!document.facId) {
      return NextResponse.json({ error: "El comprobante no llegó a emitirse." }, { status: 409 });
    }

    const updated = await applyFacDocument(id, await getDocument(document.facId));
    return NextResponse.json({ document: serializeDocument(updated) });
  } catch (error) {
    return facErrorResponse(error, "Error actualizando el estado del comprobante");
  }
}
