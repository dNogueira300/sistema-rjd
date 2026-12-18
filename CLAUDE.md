# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Sistema RJD — internal control system for a computer repair service business. Full-stack Next.js 16 app (App Router) with TypeScript, Prisma ORM, PostgreSQL (Supabase), and NextAuth authentication.

## Commands

```bash
npm run dev          # Start dev server (localhost:3000)
npm run build        # Production build
npm run lint         # ESLint
npm test             # Vitest (unit tests in src/**/__tests__)
npm run typecheck    # tsc --noEmit
npm run seed         # Seed database (creates admin@rjd.com / admin123)
npm run db:reset     # Reset database

npx prisma generate      # Regenerate Prisma client after schema changes
npx prisma migrate dev   # Create and apply migrations
npx prisma db push       # Push schema without migration
npx prisma studio        # Database GUI
```

## Architecture

- **Next.js App Router** with React Server Components by default; client components for interactive UI
- **API routes** at `src/app/api/` — RESTful CRUD for clients, technicians, equipment, payments, expenses, transactions, reports, user config
- **Authentication**: NextAuth credentials provider with JWT strategy. Middleware (`middleware.ts`) enforces role-based access (ADMINISTRADOR → full access, TECNICO → equipment only)
- **Database**: Prisma ORM → PostgreSQL. Schema at `prisma/schema.prisma`
- **State management**: TanStack Query for server state, React Hook Form for forms
- **Validation**: Zod schemas in `src/lib/validations/`
- **Styling**: Tailwind CSS 4 with Radix UI primitives. UI components in `src/components/ui/`

## Key Path Alias

`@/*` maps to `./src/*` (configured in tsconfig.json)

## Domain Model

Core entities: **User** (admin/technician roles), **Customer**, **Equipment** (with status workflow: RECEIVED → REPAIR → REPAIRED → DELIVERED), **Payment**, **Expense**, **PayrollRecord**, **Advance**

Equipment codes are auto-generated as `RJD-YYYYMMDD-NNNN`.

## Module Structure

| Module | Pages (`src/app/dashboard/`) | API (`src/app/api/`) | Components (`src/components/`) | Hooks (`src/hooks/`) |
|--------|------------------------------|----------------------|-------------------------------|----------------------|
| Clients | `clientes/` | `clients/` | `clients/` | `useClients` |
| Technicians | `tecnicos/` | `tecnicos/` | `technicians/` | `useTechnicians` |
| Equipment | `equipos/` | `equipments/` | `equipment/` | `useEquipments`, `useEquipmentDetail` |
| Finance | `finanzas/` | `payments/`, `expenses/`, `transactions/` | `finance/` | `useTransactions` |
| Reports | `reportes/` | `reports/` | `reports/` | `useReports` |

## Conventions

- Customer: `ruc` (facturas, módulo 11), `dni` (boletas de más de S/ 700), `address` and `email`, all optional.
  Validation helpers in `src/lib/peru-ids.ts`. The fields live in `src/components/clients/ClientFields.tsx`, shared
  by `ClientForm` and the «Nuevo equipo» inline client creation (same `createClientSchema`).
- Form validation: Zod 4 puts errors in `error.issues` (not `errors`); read them with `src/lib/form-errors.ts`
  (`fieldErrors`, `validateFields`, `touchedErrors`, `firstErrorField`). Submit buttons stay enabled: on click they
  show the errors next to each field and focus the first one (switching step in `EquipmentForm` if needed).
- Money: amounts are still `Float` in the database. Anything sent to system_fac (electronic invoicing) goes
  through `src/lib/money.ts`: integer cents and 2-decimal strings, never float arithmetic.
- Electronic invoicing (system_fac): `src/lib/fac/` (server-only client, payload rules, issuance service).
  Boleta or factura is issued once, at the final payment, for the full service total (advances get only the
  internal receipt). Routes: `GET/POST /api/equipments/[id]/electronic-documents`,
  `POST /api/electronic-documents/[id]/retry`, `POST /api/electronic-documents/[id]/refresh`,
  `POST /api/electronic-documents/[id]/void` (`{reason, creditNote}`; 409 `requires_credit_note` outside the void
  deadline → confirm and resend with `creditNote: true`),
  `GET /api/electronic-documents/[id]/files/{pdf|xml|cdr}` (`?format=ticket` for the PDF), `GET /api/fac/ruc/[ruc]`;
  UI in `ElectronicDocumentPanel.tsx` (admins only); the issue form's pure helpers (`parseCents`, line subtotals in
  cents, `UNIT_LABELS` «Servicio»/«Producto» for ZZ/NIU, `rucNotice` for ACTIVO/HABIDO) live in `src/lib/fac/form.ts`. Webhook receiver `POST /api/fac/webhooks` (public, HMAC
  `X-Signature` checked with `FAC_WEBHOOK_SECRET`, ±5 min; it re-reads the document from system_fac instead of
  trusting the event body). Register it in system_fac with
  `php artisan fac:client:webhook "<cliente>" https://<dominio>/api/fac/webhooks` and copy the secret it prints. Each request is saved as `ElectronicDocument` «requested» with its Idempotency-Key before calling
  system_fac, so a retry never issues twice. Detracción 020 (12 %) only for facturas > S/ 700 with a service item
  and `FAC_SERVICES_EXEMPT` not set; anonymous boleta only up to S/ 700.
  Env vars (server only, never `NEXT_PUBLIC_`): `FAC_API_URL`, `FAC_API_TOKEN`, `FAC_COMPANY_RUC`,
  `FAC_SERIES_INVOICE` (F001), `FAC_SERIES_RECEIPT` (B001), `FAC_SERIES_INVOICE_CREDIT_NOTE` (FC01),
  `FAC_SERIES_RECEIPT_CREDIT_NOTE` (BC01), `FAC_SERVICES_EXEMPT=true` (Amazonía), optional `FAC_WEBHOOK_SECRET`,
  `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`. Without the first three the panel shows «no configurada».
- Live comprobante (`src/lib/fac/status.ts`, `liveDocumentFor`): an issued or in-flight boleta/factura not voided and
  without an accepted credit note. While one exists, payments can't be created, edited or deleted, the equipment
  can't be cancelled, and no other comprobante is issued; an equipment with issued comprobantes is never deleted.
- After creating, editing or deleting a payment (and after a status change, since cancelling deletes the payments),
  call `invalidatePaymentQueries(queryClient)` from `src/lib/query-invalidation.ts`: it refreshes transactions,
  finance metrics, equipments and the «Comprobante electrónico» panel (`["electronic-documents", id]`).
- Network failures calling system_fac (`src/lib/fac/client.ts`, status 0) carry a readable cause from
  `describeNetworkError` (DNS, connection refused, timeout, TLS…); never the original message, URL or token.
- Schema changes are applied with `npx prisma db push` (the migrations folder is not authoritative).
- No Node in WSL: run npm inside Docker, e.g.
  `docker run --rm -v "$PWD":/app -w /app -u $(id -u):$(id -g) -e HOME=/tmp node:24-bookworm npm test`
  (full image: Prisma needs openssl). If registry.npmjs.org fails TLS, install with
  `npm_config_registry=https://registry.yarnpkg.com/`.

- Spanish-language UI (Peruvian locale: 9-digit phone, 11-digit RUC validation)
- Timezone: `America/Lima` (set via TZ env var)
- Optimistic UI updates via TanStack Query mutations
- PDF generation with jsPDF + html2canvas (`src/lib/pdf-generator.ts`, `src/lib/report-pdf-generator.ts`)
- Excel export with ExcelJS
- Toast notifications via Sonner
