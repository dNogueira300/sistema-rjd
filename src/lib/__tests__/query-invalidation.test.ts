import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { invalidatePaymentQueries } from "@/lib/query-invalidation";

describe("invalidatePaymentQueries", () => {
  it("invalida el panel del comprobante de cualquier equipo y las listas de pagos", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["electronic-documents", "eq-1"], { paidCents: 0 });
    queryClient.setQueryData(["transactions", { page: 1 }], []);
    queryClient.setQueryData(["clients"], []);

    await invalidatePaymentQueries(queryClient);

    expect(queryClient.getQueryState(["electronic-documents", "eq-1"])?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(["transactions", { page: 1 }])?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(["clients"])?.isInvalidated).toBe(false);
  });
});
