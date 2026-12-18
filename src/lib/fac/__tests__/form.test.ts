import { describe, expect, it } from "vitest";
import { itemSubtotalCents, itemsTotalCents, parseCents, rucNotice, UNIT_LABELS } from "../form";

describe("formulario de emisión", () => {
  it("lee importes escritos con punto o coma", () => {
    expect(parseCents("120")).toBe(12000);
    expect(parseCents("120.5")).toBe(12050);
    expect(parseCents("0,07")).toBe(7);
    expect(parseCents("1.234")).toBeNull();
    expect(parseCents("")).toBeNull();
  });

  it("calcula el subtotal en céntimos sin floats", () => {
    expect(itemSubtotalCents({ quantity: "3", unitPrice: "0.10" })).toBe(30);
    expect(itemSubtotalCents({ quantity: "0", unitPrice: "10" })).toBeNull();
    expect(itemSubtotalCents({ quantity: "", unitPrice: "10" })).toBeNull();
    expect(itemSubtotalCents({ quantity: "2", unitPrice: "abc" })).toBeNull();
  });

  it("suma las líneas o devuelve null si alguna es inválida", () => {
    expect(itemsTotalCents([{ quantity: "1", unitPrice: "30" }, { quantity: "2", unitPrice: "15.50" }])).toBe(6100);
    expect(itemsTotalCents([{ quantity: "1", unitPrice: "30" }, { quantity: "1", unitPrice: "" }])).toBeNull();
  });

  it("muestra Servicio / Producto en vez de ZZ / NIU", () => {
    expect(UNIT_LABELS.ZZ).toBe("Servicio");
    expect(UNIT_LABELS.NIU).toBe("Producto");
  });

  it("marca como aviso un RUC no activo o no habido", () => {
    expect(rucNotice({ status: "ACTIVO", condition: "HABIDO", active: true, habido: true }).alert).toBe(false);
    const notice = rucNotice({ status: "BAJA DE OFICIO", condition: "NO HABIDO", active: false, habido: false });
    expect(notice.alert).toBe(true);
    expect(notice.status).toEqual({ label: "BAJA DE OFICIO", ok: false });
  });
});
