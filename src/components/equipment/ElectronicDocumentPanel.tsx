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

interface ItemRow {
  description: string;
  unit: "ZZ" | "NIU";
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


/** Céntimos de un importe escrito en el formulario («120», «120.5», «120.50»); null si no es válido. */
function parseCents(value: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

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
  const [warnings, setWarnings] = useState<string[]>([]);
  const [items, setItems] = useState<ItemRow[]>([
    {
      description: data.suggestedDescription,
      unit: "ZZ",
      quantity: "1",
      unitPrice: centsToDecimalString(data.totalCents),
    },
  ]);

  const sumCents = useMemo(
    () =>
      items.reduce((sum, item) => {
        const cents = parseCents(item.unitPrice);
        const qty = Number(item.quantity);
        return cents === null || !Number.isInteger(qty) ? Number.NaN : sum + cents * qty;
      }, 0),
    [items],
  );
  const matchesTotal = sumCents === data.totalCents;
  const detraction = detractionFor(kind, items, data.totalCents, { servicesExempt: data.servicesExempt });
  const needsDni = kind === "RECEIPT" && data.totalCents > ANONYMOUS_RECEIPT_LIMIT_CENTS && !ruc;

  const lookup = useMutation({
    mutationFn: async () =>
      readJson<{ ruc: { name: string; address: string | null; district: string | null; province: string | null; department: string | null; warnings: string[] } }>(
        await apiFetch(`/api/fac/ruc/${ruc}`),
      ),
    onSuccess: ({ ruc: found }) => {
      setName(found.name);
      const place = [found.district, found.province, found.department].filter(Boolean).join(" - ");
      setAddress([found.address, place].filter(Boolean).join(", "));
      setWarnings(found.warnings);
      toast.success("Datos del RUC cargados desde SUNAT");
    },
    onError: (e: Error) => toast.error(e.message),
  });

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

  return (
    <div className="glass-dark p-4 rounded-lg border border-blue-500/40 space-y-4 text-sm">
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-xs text-slate-400">RUC {kind === "INVOICE" ? "*" : "(opcional)"}</span>
          <div className="flex gap-2">
            <input
              className="input-dark w-full"
              inputMode="numeric"
              value={ruc}
              onChange={(e) => setRuc(e.target.value.replace(/\D/g, "").slice(0, 11))}
              placeholder="11 dígitos"
            />
            <button
              type="button"
              onClick={() => lookup.mutate()}
              disabled={ruc.length !== 11 || lookup.isPending}
              className="px-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50"
              title="Buscar en el padrón de SUNAT"
            >
              {lookup.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            </button>
          </div>
        </label>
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

      {warnings.length > 0 && (
        <div className="text-xs text-amber-300 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <div>{warnings.join(" ")} SUNAT acepta la factura, pero el cliente no podrá usar el crédito fiscal.</div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-xs text-slate-400">Detalle (servicio = ZZ, bien = NIU)</div>
        {items.map((item, index) => (
          <div key={index} className="grid grid-cols-12 gap-2 items-center">
            <input
              className="input-dark col-span-12 md:col-span-6"
              value={item.description}
              onChange={(e) => setItem(index, { description: e.target.value })}
            />
            <select
              className="input-dark col-span-3 md:col-span-2"
              value={item.unit}
              onChange={(e) => setItem(index, { unit: e.target.value as "ZZ" | "NIU" })}
            >
              <option value="ZZ">Servicio</option>
              <option value="NIU">Bien</option>
            </select>
            <input
              className="input-dark col-span-2 md:col-span-1"
              inputMode="numeric"
              value={item.quantity}
              onChange={(e) => setItem(index, { quantity: e.target.value.replace(/\D/g, "") })}
            />
            <input
              className="input-dark col-span-5 md:col-span-2"
              inputMode="decimal"
              value={item.unitPrice}
              onChange={(e) => setItem(index, { unitPrice: e.target.value })}
            />
            <button
              type="button"
              onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}
              disabled={items.length === 1}
              className="col-span-2 md:col-span-1 text-slate-400 hover:text-red-400 disabled:opacity-30"
            >
              <Trash2 className="w-4 h-4 mx-auto" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setItems((rows) => [...rows, { description: "", unit: "NIU", quantity: "1", unitPrice: "" }])}
          className="text-xs text-blue-300 flex items-center gap-1"
        >
          <Plus className="w-3 h-3" /> Agregar ítem
        </button>
        <div className={`text-xs ${matchesTotal ? "text-slate-400" : "text-red-400"}`}>
          Suma: S/ {Number.isNaN(sumCents) ? "—" : centsToDecimalString(sumCents)} · Total del servicio: S/{" "}
          {centsToDecimalString(data.totalCents)}
          {data.servicesExempt ? " · Servicio exonerado del IGV (Amazonía)" : ""}
        </div>
        {detraction && (
          <div className="text-xs text-amber-300">
            Operación sujeta a detracción: código {detraction.code}, {detraction.percentage} %. El cliente deposita la
            detracción en la cuenta del Banco de la Nación.
          </div>
        )}
      </div>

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
