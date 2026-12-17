// src/app/api/fac/webhooks/route.ts
// Receptor de webhooks de system_fac (document.accepted, .observed, .rejected, .voided, .status_changed).
// Público, pero solo acepta cuerpos con firma HMAC válida y reciente. El evento es solo un aviso: el estado se vuelve
// a leer de system_fac (GET /documents/{id}), así un evento repetido o fuera de orden no deja un estado viejo.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDocument } from "@/lib/fac/client";
import { facConfig, isFacEnabled } from "@/lib/fac/config";
import { applyFacDocument } from "@/lib/fac/service";
import { parseDocumentEvent, verifyWebhookSignature } from "@/lib/fac/webhook";

export async function POST(request: NextRequest) {
  const secret = isFacEnabled() ? facConfig().webhookSecret : null;
  if (!secret) {
    // Sin secreto no se puede validar nada: system_fac reintentará
    return NextResponse.json({ error: "Webhooks no configurados" }, { status: 503 });
  }

  const body = await request.text();
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!verifyWebhookSignature(secret, request.headers.get("x-signature"), body, nowSeconds)) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }

  const event = parseDocumentEvent(body);
  if (!event) {
    // Eventos que no conocemos: se confirman para que no se reintenten
    return NextResponse.json({ received: true });
  }

  const document = await prisma.electronicDocument.findUnique({ where: { facId: event.facId }, select: { id: true } });
  if (!document) {
    return NextResponse.json({ received: true });
  }

  try {
    await applyFacDocument(document.id, await getDocument(event.facId));
  } catch (error) {
    // Respuesta no 2xx: system_fac reintenta la entrega más tarde
    console.error("Error procesando webhook de system_fac:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "No se pudo actualizar el comprobante" }, { status: 502 });
  }

  return NextResponse.json({ received: true });
}
