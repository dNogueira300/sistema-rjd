// src/lib/money.ts
// Importes en el borde con system_fac. Los montos de sistema-rjd se guardan como Float (Payment, Expense); hacia
// system_fac viajan como string decimal con 2 decimales y las comparaciones se hacen en céntimos enteros, nunca
// con floats. Migrar las columnas a Decimal queda para un cambio aparte.

/** Convierte un importe (Float de la BD o número del formulario) a céntimos enteros. */
export function toCents(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Importe inválido: ${value}`);
  }

  const cents = Math.round(value * 100);

  // Un Float guardado desde un importe con 2 decimales queda a menos de 1e-6 céntimos del valor exacto. Si está más
  // lejos, el importe tenía más de 2 decimales: no se redondea en silencio.
  if (Math.abs(value * 100 - cents) > 1e-6) {
    throw new RangeError(`El importe ${value} tiene más de 2 decimales`);
  }

  return cents;
}

/** Céntimos enteros → string decimal con 2 decimales ("1234.50"), el formato de la API de system_fac. */
export function centsToDecimalString(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Céntimos inválidos: ${cents}`);
  }

  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const units = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");

  return `${sign}${units}.${rest}`;
}

/** Importe → string decimal con 2 decimales. */
export function toDecimalString(value: number): string {
  return centsToDecimalString(toCents(value));
}

/** String decimal de la API ("1234.5", "1234.50") → céntimos enteros. */
export function decimalStringToCents(value: string): number {
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) {
    throw new RangeError(`Importe inválido: ${value}`);
  }

  const cents = Number(match[2]) * 100 + Number((match[3] ?? "0").padEnd(2, "0"));

  return match[1] ? -cents : cents;
}
