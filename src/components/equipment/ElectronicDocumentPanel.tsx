// src/components/equipment/ElectronicDocumentPanel.tsx
// Comprobante electrónico (boleta o factura de system_fac) del servicio de un equipo. Solo administradores.
"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, FileCheck2, FileDown, Loader2, Plus, RefreshCw, Search, Trash2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { centsToDecimalString } from "@/lib/money";
import { detractionFor, ANONYMOUS_RECEIPT_LIMIT_CENTS } from "@/lib/fac/payload";
import { canVoid, creditNoteFor, findLiveDocument } from "@/lib/fac/status";
import { itemSubtotalCents, itemsTotalCents, parseCents, rucNotice, UNIT_LABELS, type ItemUnit } from "@/lib/fac/form";
import type { FacRucLookup } from "@/lib/fac/types";
import { isValidRuc } from "@/lib/peru-ids";

type Kind = "RECEIPT" | "INVOICE";

export interface ElectronicDocumentView {
  id: string;
  kind: "RECEIPT" | "INVOICE" | "CREDIT_NOTE";
  status: string;
  issued: boolean;
  fullNumber: string | null;
  totalAmount: string;
  customerDocType: string | null;
  customerDocNumber: string | null;
  customerName: string | null;
  detractionCode: string | null;
  sunatCode: string | null;
  sunatDescription: string | null;
  errorMessage: string | null;
  referenceId: string | null;
  voidRequestedAt: string | null;
  createdAt: string;
}

interface PanelData {
  enabled: boolean;
  servicesExempt: boolean;
  totalCents: number;
  paidCents: number;
  customer: { name: string; ruc: string | null; dni: string | null; address: string | null; email: string | null };
  suggestedDescription: string;
  documents: ElectronicDocumentView[];
}

type RucLookupResult = Pick<
  FacRucLookup,
  "ruc" | "name" | "status" | "condition" | "active" | "habido" | "address" | "district" | "province" | "department" | "warnings"
>;

interface ItemRow {
  description: string;
  unit: ItemUnit;
  quantity: string;
  unitPrice: string;
}

export const KIND_LABELS: Record<ElectronicDocumentView["kind"], string> = {
  RECEIPT: "Boleta",
  INVOICE: "Factura",
  CREDIT_NOTE: "Nota de crédito",
};

export const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  requested: { label: "Sin respuesta (reintentar)", className: "bg-amber-500/20 text-amber-300" },
  failed: { label: "No emitido", className: "bg-slate-600/40 text-slate-300" },
  signed: { label: "Firmado", className: "bg-blue-500/20 text-blue-300" },
  sent: { label: "Enviado", className: "bg-blue-500/20 text-blue-300" },
  pending: { label: "Pendiente SUNAT", className: "bg-amber-500/20 text-amber-300" },
  accepted: { label: "Aceptado", className: "bg-emerald-500/20 text-emerald-300" },
  observed: { label: "Aceptado con observaciones", className: "bg-emerald-500/20 text-emerald-300" },
  rejected: { label: "Rechazado", className: "bg-red-500/20 text-red-300" },
  voided: { label: "Anulado", className: "bg-slate-600/40 text-slate-300" },
};


/** Error de las rutas de facturación, con el código de system_fac cuando lo hay (p. ej. requires_credit_note). */
class PanelError extends Error {
  constructor(
    message: string,
    public readonly code: string | null,
  ) {
    super(message);
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const { error, code } = body as { error?: string; code?: string };
    throw new PanelError(error || "Error del servicio de facturación", code ?? null);
  }
  return body as T;
}

export default function ElectronicDocumentPanel({ equipmentId }: { equipmentId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["electronic-documents", equipmentId];

  const { data, isLoading, isError, error } = useQuery({
    queryKey,
    queryFn: async () => readJson<PanelData>(await apiFetch(`/api/equipments/${equipmentId}/electronic-documents`)),
  });

  const [formOpen, setFormOpen] = useState(false);

  const retry = useMutation({
    mutationFn: async (id: string) =>
      readJson(await apiFetch(`/api/electronic-documents/${id}/retry`, { method: "POST" })),
    onSuccess: () => toast.success("Comprobante enviado"),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const refresh = useMutation({
    mutationFn: async (id: string) =>
      readJson(await apiFetch(`/api/electronic-documents/${id}/refresh`, { method: "POST" })),
    onSuccess: () => toast.success("Estado actualizado"),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando comprobantes…
      </div>
    );
  }
  if (isError || !data) {
    return <p className="text-sm text-red-400">{(error as Error)?.message ?? "No se pudo cargar"}</p>;
  }

  const active = findLiveDocument(data.documents);
  const fullyPaid = data.totalCents > 0 && data.paidCents >= data.totalCents;

  return (
    <div className="space-y-3">
      {!data.enabled && (
        <p className="text-xs text-slate-400">La facturación electrónica no está configurada en este entorno.</p>
      )}

      {data.documents.length === 0 && (
        <p className="text-xs text-slate-400">
          Sin comprobante. Al recibir el adelanto se entrega solo el comprobante de recepción; la boleta o factura se
          emite al recibir el pago final, por el total del servicio.
        </p>
      )}

      {data.documents.map((document) => (
        <DocumentRow
          key={document.id}
          document={document}
          documents={data.documents}
          onChanged={() => {
            queryClient.invalidateQueries({ queryKey });
            queryClient.invalidateQueries({ queryKey: ["equipments"] });
          }}
          onRetry={() => retry.mutate(document.id)}
          retrying={retry.isPending && retry.variables === document.id}
          onRefresh={() => refresh.mutate(document.id)}
          refreshing={refresh.isPending && refresh.variables === document.id}
        />
      ))}

      {data.enabled && !active && !formOpen && (
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          disabled={!fullyPaid}
          title={fullyPaid ? undefined : "Se emite al recibir el pago final"}
          className="btn-primary-dark px-4 py-2 rounded-lg text-sm flex items-center gap-2 disabled:opacity-50"
        >
          <FileCheck2 className="w-4 h-4" />
          {fullyPaid
            ? "Emitir boleta o factura"
            : `Falta cobrar S/ ${centsToDecimalString(Math.max(0, data.totalCents - data.paidCents))}`}
        </button>
      )}

      {formOpen && (
        <IssueForm
          equipmentId={equipmentId}
          data={data}
          onDone={() => {
            setFormOpen(false);
            queryClient.invalidateQueries({ queryKey });
            queryClient.invalidateQueries({ queryKey: ["equipments"] });
          }}
          onCancel={() => setFormOpen(false)}
        />
      )}
    </div>
  );
}

// Estados en los que SUNAT ya respondió y existe el CDR
const WITH_CDR = ["accepted", "observed", "rejected", "voided"];

function DocumentRow({
  document,
  documents,
  onChanged,
  onRetry,
  retrying,
  onRefresh,
  refreshing,
}: {
  document: ElectronicDocumentView;
  documents: ElectronicDocumentView[];
  onChanged: () => void;
  onRetry: () => void;
  retrying: boolean;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const fileUrl = (kind: "pdf" | "xml" | "cdr", format?: "ticket") =>
    `/api/electronic-documents/${document.id}/files/${kind}${format ? `?format=${format}` : ""}`;
  const [voidOpen, setVoidOpen] = useState(false);
  const reference = document.referenceId ? documents.find((d) => d.id === document.referenceId) : undefined;
  const creditNote = creditNoteFor(document, documents);
  const voidInProgress =
    document.kind !== "CREDIT_NOTE" && document.voidRequestedAt && document.status !== "voided" && !creditNote;
  const linkClass =
    "px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs flex items-center gap-1";
  const status = STATUS_LABELS[document.status] ?? { label: document.status, className: "bg-slate-600/40 text-slate-300" };

  return (
    <div className="glass-dark p-3 rounded-lg border border-slate-600 text-sm space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-100">
          {KIND_LABELS[document.kind]} {document.fullNumber ?? ""}
        </span>
        <span className={`px-2 py-0.5 rounded text-xs ${status.className}`}>{status.label}</span>
      </div>
      <div className="text-xs text-slate-400">
        S/ {document.totalAmount} · {document.customerName}
        {document.customerDocNumber ? ` (${document.customerDocType === "6" ? "RUC" : "DNI"} ${document.customerDocNumber})` : ""}
        {document.detractionCode ? ` · Detracción ${document.detractionCode}` : ""}
      </div>
      {reference && (
        <p className="text-xs text-slate-400">
          Anula {KIND_LABELS[reference.kind].toLowerCase()} {reference.fullNumber}
        </p>
      )}
      {creditNote && <p className="text-xs text-slate-300">Anulado con la nota de crédito {creditNote.fullNumber}</p>}
      {voidInProgress && (
        <p className="text-xs text-amber-300">
          Anulación enviada a SUNAT: se confirma con la comunicación de baja o el resumen diario. Usa «Actualizar
          estado» más tarde.
        </p>
      )}
      {document.sunatDescription && document.status !== "accepted" && (
        <p className="text-xs text-slate-300">SUNAT {document.sunatCode}: {document.sunatDescription}</p>
      )}
      {document.errorMessage && <p className="text-xs text-red-300">{document.errorMessage}</p>}
      {document.issued && (
        <div className="flex flex-wrap gap-2 pt-1">
          <a href={fileUrl("pdf")} target="_blank" rel="noopener" className={linkClass}>
            <FileDown className="w-3 h-3" /> PDF
          </a>
          <a href={fileUrl("pdf", "ticket")} target="_blank" rel="noopener" className={linkClass}>
            <FileDown className="w-3 h-3" /> Ticket
          </a>
          <a href={fileUrl("xml")} className={linkClass}>
            <FileDown className="w-3 h-3" /> XML
          </a>
          {WITH_CDR.includes(document.status) && (
            <a href={fileUrl("cdr")} className={linkClass}>
              <FileDown className="w-3 h-3" /> CDR
            </a>
          )}
          <button type="button" onClick={onRefresh} disabled={refreshing} className={`${linkClass} disabled:opacity-50`}>
            {refreshing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Actualizar estado
          </button>
          {canVoid(document, documents) && !voidInProgress && !voidOpen && (
            <button
              type="button"
              onClick={() => setVoidOpen(true)}
              className="px-2 py-1 rounded bg-red-900/60 hover:bg-red-800 text-red-200 text-xs flex items-center gap-1"
            >
              <Ban className="w-3 h-3" /> Anular
            </button>
          )}
        </div>
      )}
      {voidOpen && (
        <VoidForm
          document={document}
          onClose={() => setVoidOpen(false)}
          onDone={() => {
            setVoidOpen(false);
            onChanged();
          }}
        />
      )}
      {document.status === "requested" && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="mt-1 px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs flex items-center gap-1 disabled:opacity-50"
        >
          {retrying ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          Reintentar (no se emite dos veces)
        </button>
      )}
    </div>
  );
}

function IssueForm({
  equipmentId,
  data,
  onDone,
  onCancel,
}: {
  equipmentId: string;
  data: PanelData;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<Kind>(data.customer.ruc ? "INVOICE" : "RECEIPT");
  const [name, setName] = useState(data.customer.name);
  const [ruc, setRuc] = useState(data.customer.ruc ?? "");
  const [dni, setDni] = useState(data.customer.dni ?? "");
  const [address, setAddress] = useState(data.customer.address ?? "");
  // Datos del padrón de SUNAT del último RUC buscado (se descartan si el RUC cambia)
  const [found, setFound] = useState<RucLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [items, setItems] = useState<ItemRow[]>([
    {
      description: data.suggestedDescription,
      unit: "ZZ",
      quantity: "1",
      unitPrice: centsToDecimalString(data.totalCents),
    },
  ]);

  const sumCents = useMemo(() => itemsTotalCents(items), [items]);
  const matchesTotal = sumCents === data.totalCents;
  const detraction = detractionFor(kind, items, data.totalCents, { servicesExempt: data.servicesExempt });
  const needsDni = kind === "RECEIPT" && data.totalCents > ANONYMOUS_RECEIPT_LIMIT_CENTS && !ruc;
  const rucComplete = ruc.length === 11;
  const rucInvalid = rucComplete && !isValidRuc(ruc);
  const notice = found ? rucNotice(found) : null;

  const lookup = useMutation({
    mutationFn: async () => readJson<{ ruc: RucLookupResult }>(await apiFetch(`/api/fac/ruc/${ruc}`)),
    onMutate: () => {
      setLookupError(null);
      setFound(null);
    },
    onSuccess: ({ ruc: result }) => {
      setFound(result);
      setName(result.name);
      const place = [result.district, result.province, result.department].filter(Boolean).join(" - ");
      setAddress([result.address, place].filter(Boolean).join(", "));
    },
    onError: (e: Error) => setLookupError(e.message),
  });

  const changeRuc = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 11);
    setRuc(digits);
    if (found && digits !== found.ruc) setFound(null);
    setLookupError(null);
  };

  const issue = useMutation({
    mutationFn: async () =>
      readJson(
        await apiFetch(`/api/equipments/${equipmentId}/electronic-documents`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            customer: { name, ruc: ruc || null, dni: dni || null, address: address || null },
            items: items.map((item) => ({
              description: item.description,
              unit: item.unit,
              quantity: Number(item.quantity),
              unitPrice: (parseCents(item.unitPrice) ?? 0) / 100,
            })),
          }),
        }),
      ),
    onSuccess: () => {
      toast.success(kind === "INVOICE" ? "Factura emitida" : "Boleta emitida");
      onDone();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      onDone();
    },
  });

  const setItem = (index: number, patch: Partial<ItemRow>) =>
    setItems((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const rucHelpId = "issue-ruc-help";
  const differenceCents = sumCents === null ? null : data.totalCents - sumCents;

  return (
    <div className="glass-dark p-4 rounded-lg border border-blue-500/40 space-y-5 text-sm">
      <div className="flex gap-2">
        {(["RECEIPT", "INVOICE"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setKind(option)}
            className={`flex-1 py-2 rounded-lg ${kind === option ? "bg-blue-600 text-white" : "bg-slate-700 text-slate-300"}`}
          >
            {option === "RECEIPT" ? "Boleta" : "Factura"}
          </button>
        ))}
      </div>

      {/* Cliente */}
      <section className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Datos del cliente</h4>

        <div className="space-y-1">
          <label htmlFor="issue-ruc" className="text-xs text-slate-400">
            RUC {kind === "INVOICE" ? "*" : "(opcional)"}
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="issue-ruc"
              className={`input-dark w-full sm:flex-1 ${lookupError || rucInvalid ? "border-red-500" : ""}`}
              inputMode="numeric"
              value={ruc}
              onChange={(e) => changeRuc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && rucComplete && !rucInvalid) {
                  e.preventDefault();
                  lookup.mutate();
                }
              }}
              placeholder="11 dígitos"
              aria-invalid={lookupError || rucInvalid ? true : undefined}
              aria-describedby={rucHelpId}
            />
            <button
              type="button"
              onClick={() => lookup.mutate()}
              disabled={!rucComplete || rucInvalid || lookup.isPending}
              className="shrink-0 px-4 py-2 rounded-lg bg-blue-600/20 border border-blue-500/50 text-blue-200 hover:bg-blue-600/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {lookup.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {lookup.isPending ? "Buscando…" : "Buscar en SUNAT"}
            </button>
          </div>
          <div id={rucHelpId} aria-live="polite">
            {lookupError ? (
              <p className="text-xs text-red-400">{lookupError}</p>
            ) : rucInvalid ? (
              <p className="text-xs text-red-400">El dígito verificador del RUC no es válido.</p>
            ) : (
              !found && (
                <p className="text-xs text-slate-500">
                  Busca el RUC para completar la razón social y la dirección desde el padrón de SUNAT.
                </p>
              )
            )}
          </div>
        </div>

        {found && notice && (
          <div
            className={`rounded-lg border p-3 space-y-2 ${
              notice.alert ? "border-amber-500/60 bg-amber-500/10" : "border-emerald-600/40 bg-emerald-600/5"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">Padrón de SUNAT · RUC {found.ruc}</span>
              <div className="flex gap-2">
                <StateBadge label="Estado" value={notice.status.label} ok={notice.status.ok} />
                <StateBadge label="Condición" value={notice.condition.label} ok={notice.condition.ok} />
              </div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-slate-500">Razón social</dt>
              <dd className="text-slate-200">{found.name}</dd>
              <dt className="text-slate-500">Dirección</dt>
              <dd className="text-slate-200">
                {[found.address, [found.district, found.province, found.department].filter(Boolean).join(" - ")]
                  .filter(Boolean)
                  .join(", ") || "Sin dirección registrada"}
              </dd>
            </dl>
            {notice.alert && (
              <div role="alert" className="flex gap-2 rounded-md bg-amber-500/15 p-2 text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-semibold">
                    Atención: el contribuyente {!found.active ? `no está ACTIVO (${found.status})` : ""}
                    {!found.active && !found.habido ? " y " : ""}
                    {!found.habido ? `está ${found.condition}` : ""}.
                  </p>
                  {found.warnings.length > 0 && <p>{found.warnings.join(" ")}</p>}
                  {kind === "INVOICE" && (
                    <p>SUNAT acepta la factura, pero el cliente no podrá usar el crédito fiscal.</p>
                  )}
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">Puedes corregir la razón social y la dirección abajo.</p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {kind === "RECEIPT" && (
            <label className="space-y-1">
              <span className="text-xs text-slate-400">DNI {needsDni ? "* (boleta de más de S/ 700)" : "(opcional)"}</span>
              <input
                className="input-dark w-full"
                inputMode="numeric"
                value={dni}
                onChange={(e) => setDni(e.target.value.replace(/\D/g, "").slice(0, 8))}
                placeholder="8 dígitos"
              />
            </label>
          )}
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs text-slate-400">{kind === "INVOICE" ? "Razón social *" : "Nombre"}</span>
            <input className="input-dark w-full" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs text-slate-400">Dirección (opcional)</span>
            <input className="input-dark w-full" value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
        </div>
      </section>

      {/* Detalle: una fila por ítem en pantallas anchas; en angostas la descripción va en su propia fila */}
      <section className="space-y-2 @container">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Detalle</h4>
          <span className="text-xs text-slate-500">Servicio: mano de obra · Producto: repuestos o bienes</span>
        </div>

        <div className={`hidden @2xl:grid ${DETAIL_GRID} text-xs text-slate-400 px-1`} aria-hidden="true">
          <span>Descripción</span>
          <span>Tipo</span>
          <span className="text-right">Cantidad</span>
          <span className="text-right">Precio unitario</span>
          <span className="text-right">Subtotal</span>
          <span />
        </div>

        {items.map((item, index) => {
          const subtotal = itemSubtotalCents(item);
          const label = (text: string) => <span className="text-xs text-slate-500 @2xl:sr-only">{text}</span>;
          return (
            <div
              key={index}
              className={`grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-slate-700 p-2 @2xl:border-0 @2xl:p-0 @2xl:items-center ${DETAIL_GRID_WIDE}`}
            >
              <label className="col-span-2 sm:col-span-4 @2xl:col-span-1 space-y-1">
                {label("Descripción")}
                <input
                  className="input-dark w-full"
                  value={item.description}
                  onChange={(e) => setItem(index, { description: e.target.value })}
                  placeholder="Descripción del servicio o producto"
                  title={item.description}
                />
              </label>
              <label className="space-y-1">
                {label("Tipo")}
                <select
                  className="input-dark w-full"
                  value={item.unit}
                  onChange={(e) => setItem(index, { unit: e.target.value as ItemUnit })}
                >
                  {(Object.keys(UNIT_LABELS) as ItemUnit[]).map((unit) => (
                    <option key={unit} value={unit}>
                      {UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                {label("Cantidad")}
                <input
                  className="input-dark w-full text-right"
                  inputMode="numeric"
                  value={item.quantity}
                  onChange={(e) => setItem(index, { quantity: e.target.value.replace(/\D/g, "") })}
                />
              </label>
              <label className="space-y-1">
                {label("Precio unitario (S/)")}
                <input
                  className="input-dark w-full text-right"
                  inputMode="decimal"
                  value={item.unitPrice}
                  onChange={(e) => setItem(index, { unitPrice: e.target.value })}
                  placeholder="0.00"
                />
              </label>
              <div className="space-y-1">
                {label("Subtotal")}
                <div className="py-2 text-right text-slate-200 tabular-nums">
                  {subtotal === null ? "—" : `S/ ${centsToDecimalString(subtotal)}`}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-4 @2xl:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}
                  disabled={items.length === 1}
                  className="p-2 text-slate-400 hover:text-red-400 disabled:opacity-30"
                  aria-label={`Quitar ítem ${index + 1}`}
                  title="Quitar ítem"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => setItems((rows) => [...rows, { description: "", unit: "NIU", quantity: "1", unitPrice: "" }])}
          className="text-xs text-blue-300 flex items-center gap-1"
        >
          <Plus className="w-3 h-3" /> Agregar ítem
        </button>

        <div className="border-t border-slate-700 pt-2 space-y-1 text-xs">
          <div className="flex justify-between text-slate-300">
            <span>Suma del detalle</span>
            <span className={`tabular-nums font-medium ${matchesTotal ? "text-slate-100" : "text-red-400"}`}>
              S/ {sumCents === null ? "—" : centsToDecimalString(sumCents)}
            </span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Total del servicio{data.servicesExempt ? " (exonerado del IGV, Amazonía)" : ""}</span>
            <span className="tabular-nums">S/ {centsToDecimalString(data.totalCents)}</span>
          </div>
          {!matchesTotal && (
            <p className="text-red-400">
              {differenceCents === null
                ? "Revisa la cantidad y el precio de cada ítem."
                : `La suma debe ser igual al total del servicio (${differenceCents > 0 ? "faltan" : "sobran"} S/ ${centsToDecimalString(Math.abs(differenceCents))}).`}
            </p>
          )}
        </div>
        {detraction && (
          <div className="text-xs text-amber-300">
            Operación sujeta a detracción: código {detraction.code}, {detraction.percentage} %. El cliente deposita la
            detracción en la cuenta del Banco de la Nación.
          </div>
        )}
      </section>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={issue.isPending}
          className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-100 py-2 rounded-lg"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => issue.mutate()}
          disabled={issue.isPending || !matchesTotal || !name.trim()}
          className="btn-primary-dark flex-1 py-2 rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {issue.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
          {issue.isPending ? "Enviando a SUNAT…" : `Emitir ${kind === "INVOICE" ? "factura" : "boleta"}`}
        </button>
      </div>
    </div>
  );
}

// Columnas del detalle en pantallas anchas: la descripción ocupa todo el espacio que queda
const DETAIL_GRID = "grid-cols-[minmax(0,1fr)_7.5rem_5rem_7.5rem_7rem_2.5rem] gap-2";
const DETAIL_GRID_WIDE = "@2xl:grid-cols-[minmax(0,1fr)_7.5rem_5rem_7.5rem_7rem_2.5rem]";

function StateBadge({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <span
      className={`px-2 py-0.5 rounded text-xs font-medium ${
        ok ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"
      }`}
    >
      {label}: {value}
    </span>
  );
}

function VoidForm({
  document,
  onClose,
  onDone,
}: {
  document: ElectronicDocumentView;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  // Fuera del plazo de baja system_fac pide confirmar la nota de crédito
  const [needsCreditNote, setNeedsCreditNote] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async (creditNote: boolean) =>
      readJson<{ method: string; creditNote: ElectronicDocumentView | null }>(
        await apiFetch(`/api/electronic-documents/${document.id}/void`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason, creditNote }),
        }),
      ),
    onSuccess: (result) => {
      toast.success(
        result.creditNote
          ? `Nota de crédito ${result.creditNote.fullNumber ?? ""} emitida`
          : "Anulación enviada a SUNAT",
      );
      onDone();
    },
    onError: (e: Error) => {
      if (e instanceof PanelError && e.code === "requires_credit_note") {
        setNeedsCreditNote(e.message);
        return;
      }
      toast.error(e.message);
    },
  });

  const valid = reason.trim().length >= 3;

  return (
    <div className="mt-2 p-3 rounded-lg border border-red-500/40 space-y-2">
      <label className="space-y-1 block">
        <span className="text-xs text-slate-400">Motivo de la anulación (va a SUNAT, máx. 100 caracteres)</span>
        <input
          className="input-dark w-full"
          value={reason}
          maxLength={100}
          onChange={(e) => {
            setReason(e.target.value);
            setNeedsCreditNote(null);
          }}
          placeholder="Ej.: ERROR EN EL RUC DEL CLIENTE"
        />
      </label>

      {needsCreditNote && (
        <div className="text-xs text-amber-300 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <div>
            {needsCreditNote} Se emitirá una nota de crédito (motivo 01, anulación de la operación) por S/{" "}
            {document.totalAmount}.
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={mutation.isPending}
          className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-100 py-1.5 rounded-lg text-xs"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => mutation.mutate(needsCreditNote !== null)}
          disabled={!valid || mutation.isPending}
          className="flex-1 bg-red-700 hover:bg-red-600 text-white py-1.5 rounded-lg text-xs flex items-center justify-center gap-1 disabled:opacity-50"
        >
          {mutation.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
          {needsCreditNote !== null ? "Emitir nota de crédito" : `Anular ${KIND_LABELS[document.kind].toLowerCase()}`}
        </button>
      </div>
    </div>
  );
}
