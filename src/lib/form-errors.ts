// src/lib/form-errors.ts
// Errores de validación de formularios a partir de Zod 4 (los errores están en `issues`, no en `errors`).

/** Primer mensaje de error por campo (primer segmento de la ruta); {} si no es un error de Zod. */
export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!error || typeof error !== "object" || !("issues" in error)) return result;

  const { issues } = error as { issues: Array<{ path: PropertyKey[]; message: string }> };
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in result)) {
      result[field] = issue.message;
    }
  }
  return result;
}

/** Errores de un esquema para unos datos; vacío si son válidos. */
export function validateFields(
  schema: { safeParse(data: unknown): { success: boolean; error?: unknown } },
  data: unknown,
): Record<string, string> {
  const parsed = schema.safeParse(data);
  return parsed.success ? {} : fieldErrors(parsed.error);
}

/** Solo los errores de los campos que el usuario ya tocó. */
export function touchedErrors(
  errors: Record<string, string>,
  touched: Record<string, boolean>,
): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).filter(([field]) => touched[field]));
}

/** Primer campo con error según el orden en que aparecen en pantalla; null si no hay errores. */
export function firstErrorField<T extends string>(
  errors: Record<string, string>,
  order: readonly T[],
): T | null {
  return order.find((field) => field in errors) ?? null;
}
