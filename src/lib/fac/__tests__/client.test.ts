import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { describeNetworkError, lookupRuc, FacApiError } = await import("../client");

const TOKEN = "tok_secreto_123";
const URL = "https://fac.interno.example.com/api/v1";

function fetchFailed(cause: unknown): TypeError {
  return new TypeError("fetch failed", { cause });
}

function withCode(code: string, message = `getaddrinfo ${code} fac.interno.example.com`) {
  return Object.assign(new Error(message), { code });
}

describe("describeNetworkError", () => {
  it("traduce el código de la causa", () => {
    expect(describeNetworkError(fetchFailed(withCode("ENOTFOUND")))).toBe("no se encontró el servidor (DNS)");
    expect(describeNetworkError(fetchFailed(withCode("ECONNREFUSED")))).toBe("el servidor rechazó la conexión");
  });

  it("reconoce el timeout de AbortSignal.timeout", () => {
    expect(describeNetworkError(new DOMException("signal timed out", "TimeoutError"))).toBe(
      "tiempo de espera agotado",
    );
  });

  it("lee el código dentro de un AggregateError", () => {
    const aggregate = new AggregateError([withCode("ECONNREFUSED")], "");
    expect(describeNetworkError(fetchFailed(aggregate))).toBe("el servidor rechazó la conexión");
  });

  it("muestra el código desconocido sin el mensaje original", () => {
    const text = describeNetworkError(fetchFailed(withCode("EWEIRD")));
    expect(text).toBe("error de red (EWEIRD)");
    expect(text).not.toContain("fac.interno");
  });

  it("sin causa usa el nombre del error", () => {
    expect(describeNetworkError(new TypeError("x"))).toBe("error de red (TypeError)");
  });
});

describe("request ante un fallo de red", () => {
  beforeEach(() => {
    vi.stubEnv("FAC_API_URL", URL);
    vi.stubEnv("FAC_API_TOKEN", TOKEN);
    vi.stubEnv("FAC_COMPANY_RUC", "10439991548");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("explica la causa sin exponer el token ni la URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(fetchFailed(withCode("ENOTFOUND"))));

    const error = await lookupRuc("20100070970").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FacApiError);
    const { message, status } = error as InstanceType<typeof FacApiError>;
    expect(status).toBe(0);
    expect(message).toBe("No se pudo conectar con el servicio de facturación: no se encontró el servidor (DNS).");
    expect(message).not.toContain(TOKEN);
    expect(message).not.toContain("fac.interno");
  });
});
