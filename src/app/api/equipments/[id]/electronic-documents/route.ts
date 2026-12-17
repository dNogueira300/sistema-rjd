// src/app/api/equipments/[id]/electronic-documents/route.ts
// Comprobantes electrónicos (boleta o factura) de un equipo, emitidos con system_fac.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { toCents } from "@/lib/money";
import { facConfig, isFacEnabled } from "@/lib/fac/config";
import { facErrorResponse, requireAdmin, serializeDocument } from "@/lib/fac/http";
import { issueForEquipment, paymentSummary } from "@/lib/fac/service";

// La emisión espera la respuesta de SUNAT (?sync=true, hasta ~25 s en system_fac)
export const maxDuration = 60;

interface RouteParams {
  params: Promise<{ id: string }>;
}

const issueSchema = z.object({
  kind: z.enum(["RECEIPT", "INVOICE"]),
  customer: z.object({
    name: z.string().trim().min(1, "El nombre es obligatorio").max(500),
    ruc: z.string().trim().max(11).optional().nullable(),
    dni: z.string().trim().max(8).optional().nullable(),
    address: z.string().trim().max(200).optional().nullable(),
    email: z.string().trim().email().max(255).optional().nullable().or(z.literal("")),
  }),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        unit: z.enum(["ZZ", "NIU"]),
        quantity: z.number().int().positive().max(9999),
        unitPrice: z.number().positive(),
      }),
    )
    .min(1)
    .max(50),
});

const TYPE_LABELS: Record<string, string> = {
  PC: "PC",
  LAPTOP: "laptop",
  PRINTER: "impresora",
  PLOTTER: "plotter",
  OTHER: "equipo",
};

/** Descripción por defecto del ítem de servicio: «Mantenimiento de impresora Kyocera 2640 S/N …». */
function suggestedDescription(equipment: {
  type: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  serviceType: string | null;
}): string {
  const service = equipment.serviceType?.trim() || "Servicio técnico";
  const parts = [`${service} de ${TYPE_LABELS[equipment.type] ?? "equipo"}`, equipment.brand, equipment.model];
  const description = parts.filter(Boolean).join(" ");

  return equipment.serialNumber ? `${description} S/N ${equipment.serialNumber}` : description;
}

// GET: comprobantes del equipo y si se puede emitir
export async function GET(_request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const equipment = await prisma.equipment.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        type: true,
        brand: true,
        model: true,
        serialNumber: true,
        serviceType: true,
        customer: { select: { name: true, ruc: true, dni: true, address: true, email: true } },
        payments: { select: { totalAmount: true, advanceAmount: true }, orderBy: { paymentDate: "asc" } },
        electronicDocuments: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!equipment) {
      return NextResponse.json({ error: "Equipo no encontrado" }, { status: 404 });
    }

    const { totalCents, paidCents } = paymentSummary(equipment.payments);
    const enabled = isFacEnabled();

    return NextResponse.json({
      enabled,
      // Servicios exonerados del IGV (Amazonía): sin detracción
      servicesExempt: enabled ? facConfig().servicesExempt : false,
      totalCents,
      paidCents,
      customer: equipment.customer,
      suggestedDescription: suggestedDescription(equipment),
      documents: equipment.electronicDocuments.map(serializeDocument),
    });
  } catch (error) {
    return facErrorResponse(error, "Error listando comprobantes electrónicos");
  }
}

// POST: emite la boleta o factura del servicio (al recibir el pago final)
export async function POST(request: NextRequest, { params }: RouteParams) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const input = issueSchema.parse(await request.json());

    const document = await issueForEquipment(
      id,
      {
        kind: input.kind,
        customer: input.customer,
        items: input.items.map((item) => ({
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          unitPriceCents: toCents(item.unitPrice),
        })),
      },
      auth.userId,
    );

    return NextResponse.json({ document: serializeDocument(document) }, { status: 201 });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return facErrorResponse(error, "Error emitiendo comprobante electrónico");
  }
}
