// src/app/api/fac/ruc/[ruc]/route.ts
// Consulta de RUC en el padrón de SUNAT a través de system_fac (GET /lookup/ruc/{ruc}).
import { NextRequest, NextResponse } from "next/server";
import { lookupRuc } from "@/lib/fac/client";
import { facErrorResponse, requireAdmin } from "@/lib/fac/http";
import { isValidRuc } from "@/lib/peru-ids";

interface RouteParams {
  params: Promise<{ ruc: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  const { ruc } = await params;
  if (!isValidRuc(ruc)) {
    return NextResponse.json({ error: "RUC inválido (11 dígitos y dígito verificador)." }, { status: 400 });
  }

  try {
    return NextResponse.json({ ruc: await lookupRuc(ruc) });
  } catch (error) {
    return facErrorResponse(error, "Error consultando RUC");
  }
}
