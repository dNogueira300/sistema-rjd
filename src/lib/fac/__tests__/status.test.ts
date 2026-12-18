import { describe, expect, it } from "vitest";
import { canVoid, findLiveDocument } from "../status";

const doc = (id: string, kind: string, status: string, referenceId: string | null = null) => ({
  id,
  kind,
  status,
  referenceId,
});

describe("findLiveDocument", () => {
  it("una factura aceptada es vigente", () => {
    expect(findLiveDocument([doc("a", "INVOICE", "accepted")])?.id).toBe("a");
  });

  it("un pedido sin respuesta también bloquea", () => {
    expect(findLiveDocument([doc("a", "RECEIPT", "requested")])?.id).toBe("a");
  });

  it("anulado, rechazado o fallido no es vigente", () => {
    expect(
      findLiveDocument([doc("a", "INVOICE", "voided"), doc("b", "RECEIPT", "rejected"), doc("c", "RECEIPT", "failed")]),
    ).toBeUndefined();
  });

  it("una nota de crédito aceptada libera el comprobante", () => {
    expect(
      findLiveDocument([doc("a", "INVOICE", "accepted"), doc("n", "CREDIT_NOTE", "accepted", "a")]),
    ).toBeUndefined();
  });

  it("una nota de crédito aún en curso no lo libera", () => {
    expect(findLiveDocument([doc("a", "INVOICE", "accepted"), doc("n", "CREDIT_NOTE", "sent", "a")])?.id).toBe("a");
  });

  it("la nota de crédito misma nunca es el comprobante vigente", () => {
    expect(findLiveDocument([doc("n", "CREDIT_NOTE", "accepted", "x")])).toBeUndefined();
  });
});

describe("canVoid", () => {
  it("solo aceptados u observados y sin nota en curso", () => {
    const accepted = doc("a", "INVOICE", "accepted");
    expect(canVoid(accepted, [accepted])).toBe(true);
    expect(canVoid(doc("b", "INVOICE", "pending"), [])).toBe(false);
    expect(canVoid(doc("c", "CREDIT_NOTE", "accepted", "a"), [])).toBe(false);

    const note = doc("n", "CREDIT_NOTE", "signed", "a");
    expect(canVoid(accepted, [accepted, note])).toBe(false);

    const rejectedNote = doc("n", "CREDIT_NOTE", "rejected", "a");
    expect(canVoid(accepted, [accepted, rejectedNote])).toBe(true);
  });
});
