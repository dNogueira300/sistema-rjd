// src/lib/peru-ids.ts
// Validación de documentos de identidad peruanos (sin dependencias: se usa en cliente y servidor).

/** RUC: 11 dígitos, prefijo de tipo de contribuyente y dígito verificador (módulo 11). */
const RUC_PREFIX = /^(10|15|16|17|20)\d{9}$/;
const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export function isValidRuc(value: string): boolean {
  const ruc = value.replace(/\D/g, "");
  if (!RUC_PREFIX.test(ruc)) return false;

  const sum = RUC_WEIGHTS.reduce(
    (acc, weight, i) => acc + weight * Number(ruc[i]),
    0,
  );
  const digit = (11 - (sum % 11)) % 10;

  return digit === Number(ruc[10]);
}

/** DNI: exactamente 8 dígitos. */
export function isValidDni(value: string): boolean {
  return /^\d{8}$/.test(value);
}
