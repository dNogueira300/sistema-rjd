import { describe, expect, it } from "vitest";
import { buildDocumentPayload, detractionFor, PayloadError, type PayloadSettings } from "@/lib/fac/payload";

const settings: PayloadSettings = {
  companyRuc: "10452159428",
  invoiceSeries: "F001",
  receiptSeries: "B001",
  servicesExempt: false,
};

const service = (cents: number) => ({
  description: "Mantenimiento general y cambio de unidad de imagen de impresora Kyocera 2640",
  unit: "ZZ" as const,
  quantity: 1,
  unitPriceCents: cents,
});

describe("buildDocumentPayload", () => {
  it("boleta de hasta S/ 700 sin documento va a «clientes varios»", () => {
    const built = buildDocumentPayload({
      kind: "RECEIPT",
      customer: { name: "Juan Pérez" },
      items: [service(70000)],
      expectedTotalCents: 70000,
      externalId: "rjd-RJD-20261217-0001-1",
      settings,
    });

    expect(built.payload).toEqual({
      company_ruc: "10452159428",
      series: "B001",
      items: [{
        description: "MANTENIMIENTO GENERAL Y CAMBIO DE UNIDAD DE IMAGEN DE IMPRESORA KYOCERA 2640",
        quantity: "1",
        unit_price: "700.00",
        unit: "ZZ",
      }],
      external_id: "rjd-RJD-20261217-0001-1",
    });
    expect(built.detraction).toBeNull();
  });

  it("boleta de más de S/ 700 exige DNI (o RUC) y nombre", () => {
    const base = { kind: "RECEIPT" as const, items: [service(70001)], expectedTotalCents: 70001, externalId: "x", settings };

    expect(() => buildDocumentPayload({ ...base, customer: { name: "Juan" } })).toThrow(PayloadError);
    expect(buildDocumentPayload({ ...base, customer: { name: "Juan", dni: "12345678" } }).customer)
      .toEqual({ doc_type: "1", doc_number: "12345678", name: "Juan" });
    expect(buildDocumentPayload({ ...base, customer: { name: "Juan", ruc: "10452159428" } }).customer)
      .toEqual({ doc_type: "6", doc_number: "10452159428", name: "Juan" });
    expect(() => buildDocumentPayload({ ...base, customer: { name: "Juan", dni: "1234" } })).toThrow("8 dígitos");
  });

  it("factura exige RUC válido y razón social, y lleva la dirección si la hay", () => {
    const base = { kind: "INVOICE" as const, items: [service(50000)], expectedTotalCents: 50000, externalId: "x", settings };

    expect(() => buildDocumentPayload({ ...base, customer: { name: "Empresa", ruc: "20100070971" } })).toThrow("RUC");
    expect(() => buildDocumentPayload({ ...base, customer: { name: " ", ruc: "20100070970" } })).toThrow("razón social");
    expect(buildDocumentPayload({ ...base, customer: { name: "EMPRESA S.A.C.", ruc: "20100070970", address: " AV. X 123 " } }).payload)
      .toMatchObject({ series: "F001", customer: { doc_type: "6", doc_number: "20100070970", name: "EMPRESA S.A.C.", address: "AV. X 123" } });
  });

  it("los ítems deben sumar exactamente el total del servicio", () => {
    expect(() => buildDocumentPayload({
      kind: "RECEIPT",
      customer: { name: "Juan" },
      items: [service(30000), { description: "Tóner", unit: "NIU", quantity: 2, unitPriceCents: 5000 }],
      expectedTotalCents: 45000,
      externalId: "x",
      settings,
    })).toThrow("suman S/ 400.00");
  });
});

describe("detractionFor", () => {
  it("factura de servicio gravado de más de S/ 700: código 020 al 12 %", () => {
    expect(detractionFor("INVOICE", [{ unit: "ZZ" }], 70001, settings)).toEqual({ code: "020", percentage: "12.00" });
  });

  it("no aplica en S/ 700.00 exactos, en boletas, con solo bienes ni con servicios exonerados (Amazonía)", () => {
    expect(detractionFor("INVOICE", [{ unit: "ZZ" }], 70000, settings)).toBeNull();
    expect(detractionFor("RECEIPT", [{ unit: "ZZ" }], 90000, settings)).toBeNull();
    expect(detractionFor("INVOICE", [{ unit: "NIU" }], 90000, settings)).toBeNull();
    expect(detractionFor("INVOICE", [{ unit: "ZZ" }], 90000, { servicesExempt: true })).toBeNull();
  });

  it("la factura arma el bloque detraction en el payload", () => {
    const built = buildDocumentPayload({
      kind: "INVOICE",
      customer: { name: "EMPRESA S.A.C.", ruc: "20100070970" },
      items: [service(118000)],
      expectedTotalCents: 118000,
      externalId: "x",
      settings,
    });

    expect(built.payload.detraction).toEqual({ code: "020", percentage: "12.00" });
  });
});
