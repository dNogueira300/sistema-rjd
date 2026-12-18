import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fieldErrors, firstErrorField, touchedErrors, validateFields } from "@/lib/form-errors";
import { createEquipmentSchema, REPORTED_FLAW_MIN } from "@/lib/validations/equipment";
import { createClientSchema } from "@/lib/validations/client";

describe("form-errors", () => {
  it("lee los errores de Zod 4 desde issues, el primero por campo", () => {
    const schema = z.object({ a: z.string().min(1, "falta a").min(3, "corto"), b: z.number() });
    const result = schema.safeParse({ a: "", b: "x" });
    expect(fieldErrors(result.error)).toEqual({ a: "falta a", b: expect.any(String) });
  });

  it("devuelve {} para lo que no es un error de Zod", () => {
    expect(fieldErrors(new Error("x"))).toEqual({});
    expect(fieldErrors(null)).toEqual({});
  });

  it("detecta una falla más corta que el mínimo", () => {
    const errors = validateFields(createEquipmentSchema, {
      customerId: "ckabcdefghijklmnopqrstuvw",
      type: "PC",
      reportedFlaw: "abc",
    });
    expect(REPORTED_FLAW_MIN).toBe(5);
    expect(errors.reportedFlaw).toMatch(/al menos 5/);
  });

  it("elige el primer campo con error según el orden de pantalla", () => {
    const order = ["customerId", "type", "reportedFlaw", "others"] as const;
    expect(firstErrorField({ others: "x", reportedFlaw: "y" }, order)).toBe("reportedFlaw");
    expect(firstErrorField({}, order)).toBeNull();
  });

  it("filtra los errores de campos no tocados", () => {
    expect(touchedErrors({ a: "1", b: "2" }, { b: true })).toEqual({ b: "2" });
  });

  it("valida RUC con dígito verificador, DNI y correo del cliente nuevo", () => {
    const errors = validateFields(createClientSchema, {
      name: "Juan Pérez",
      phone: "987654321",
      ruc: "20123456780",
      dni: "123",
      address: "",
      email: "no-es-correo",
    });
    expect(Object.keys(errors).sort()).toEqual(["dni", "email", "ruc"]);
  });
});
