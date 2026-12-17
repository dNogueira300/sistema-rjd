import { describe, expect, it } from "vitest";
import {
  centsToDecimalString,
  decimalStringToCents,
  toCents,
  toDecimalString,
} from "@/lib/money";

describe("money", () => {
  it("convierte Floats con 2 decimales sin pérdida", () => {
    expect(toDecimalString(0.1 + 0.2)).toBe("0.30");
    expect(toDecimalString(700)).toBe("700.00");
    expect(toDecimalString(1234.5)).toBe("1234.50");
    expect(toCents(19.99)).toBe(1999);
  });

  it("rechaza importes con más de 2 decimales o inválidos", () => {
    expect(() => toCents(12.345)).toThrow(RangeError);
    expect(() => toCents(Number.NaN)).toThrow(RangeError);
    expect(() => toCents(Infinity)).toThrow(RangeError);
  });

  it("formatea céntimos negativos y pequeños", () => {
    expect(centsToDecimalString(5)).toBe("0.05");
    expect(centsToDecimalString(-150)).toBe("-1.50");
  });

  it("lee los importes de la API", () => {
    expect(decimalStringToCents("700.00")).toBe(70000);
    expect(decimalStringToCents("700.5")).toBe(70050);
    expect(decimalStringToCents("12")).toBe(1200);
    expect(() => decimalStringToCents("1.234")).toThrow(RangeError);
  });
});
