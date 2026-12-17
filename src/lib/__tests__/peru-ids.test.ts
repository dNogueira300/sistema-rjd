import { describe, expect, it } from "vitest";
import { isValidDni, isValidRuc } from "@/lib/peru-ids";

describe("peru-ids", () => {
  it("valida el dígito verificador del RUC", () => {
    expect(isValidRuc("20100070970")).toBe(true);
    expect(isValidRuc("20000000001")).toBe(true);
    expect(isValidRuc("20100070971")).toBe(false);
    expect(isValidRuc("30100070970")).toBe(false);
    expect(isValidRuc("2010007097")).toBe(false);
  });

  it("valida el DNI de 8 dígitos", () => {
    expect(isValidDni("12345678")).toBe(true);
    expect(isValidDni("1234567")).toBe(false);
    expect(isValidDni("1234567a")).toBe(false);
  });
});
