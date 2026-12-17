// src/app/api/electronic-documents/[id]/files/[kind]/route.ts
// Descarga el PDF (A4 o ticket), el XML firmado o el CDR de SUNAT del comprobante, a través de system_fac.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadFile } from "@/lib/fac/client";
import { facErrorResponse, requireAdmin } from "@/lib/fac/http";

interface RouteParams {
  params: Promise<{ id: string; kind: string }>;
}

const KINDS = {
  pdf: { extension: "pdf", contentType: "application/pdf" },
  xml: { extension: "xml", contentType: "application/xml" },
  cdr: { extension: "zip", contentType: "application/zip" },
} as const;

export async function GET(request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  const { id, kind } = await params;
  if (!(kind in KINDS)) {
    return NextResponse.json({ error: "Archivo no válido" }, { status: 400 });
  }
  const file = KINDS[kind as keyof typeof KINDS];
  const format = request.nextUrl.searchParams.get("format") === "ticket" ? "ticket" : "a4";

  try {
    const document = await prisma.electronicDocument.findUnique({
      where: { id },
      select: { facId: true, fullNumber: true },
    });
    if (!document) {
      return NextResponse.json({ error: "Comprobante no encontrado" }, { status: 404 });
    }
    if (!document.facId) {
      return NextResponse.json({ error: "El comprobante no llegó a emitirse." }, { status: 409 });
    }

    const upstream = await downloadFile(document.facId, kind as keyof typeof KINDS, format);
    const name = `${(document.fullNumber ?? document.facId).replace(/[^\w.-]/g, "_")}${kind === "cdr" ? "-cdr" : ""}.${file.extension}`;
    const disposition = kind === "pdf" ? "inline" : "attachment";

    return new NextResponse(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? file.contentType,
        "Content-Disposition": `${disposition}; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return facErrorResponse(error, "Error descargando archivo del comprobante");
  }
}
