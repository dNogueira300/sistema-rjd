// src/components/clients/ClientFields.tsx
// Campos del cliente (nombre, teléfono, RUC, DNI, dirección y correo). Los usan el módulo Clientes y el alta de
// cliente dentro de «Nuevo equipo», con la misma validación (createClientSchema + src/lib/peru-ids.ts).
"use client";

import type { ReactNode } from "react";
import { User, Phone, FileText, IdCard, MapPin, Mail } from "lucide-react";
import { formatPhone, formatRUC } from "@/lib/validations/client";
import type { CreateClientData, ClientFormErrors } from "@/types/client";

export type ClientField = keyof CreateClientData;

/** Orden de los campos en pantalla (para llevar el foco al primero con error). */
export const CLIENT_FIELD_ORDER: readonly ClientField[] = ["name", "phone", "ruc", "dni", "address", "email"];

export const EMPTY_CLIENT: Required<CreateClientData> = {
  name: "",
  phone: "",
  ruc: "",
  dni: "",
  address: "",
  email: "",
};

/** id del input de un campo, para enlazar la etiqueta y mover el foco. */
export const clientFieldId = (idPrefix: string, field: ClientField) => `${idPrefix}-${field}`;

interface ClientFieldsProps {
  value: CreateClientData;
  onChange: (field: ClientField, value: string) => void;
  onBlur: (field: ClientField) => void;
  errors: ClientFormErrors;
  disabled?: boolean;
  /** Prefijo de los id de los inputs (único por formulario). */
  idPrefix: string;
}

const onlyDigits = (value: string, max: number) => value.replace(/\D/g, "").slice(0, max);

function Field({
  id,
  icon,
  label,
  error,
  children,
}: {
  id: string;
  icon: ReactNode;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-200 flex items-center space-x-2 mb-2">
        {icon}
        <span>{label}</span>
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-red-400 text-xs mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

export default function ClientFields({ value, onChange, onBlur, errors, disabled = false, idPrefix }: ClientFieldsProps) {
  const id = (field: ClientField) => clientFieldId(idPrefix, field);
  const a11y = (field: ClientField) => ({
    id: id(field),
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `${id(field)}-error` : undefined,
    onBlur: () => onBlur(field),
    disabled,
  });
  const border = (field: ClientField) => (errors[field] ? "border-red-500" : "");

  return (
    <div className="space-y-5">
      <Field id={id("name")} icon={<User className="w-4 h-4 text-blue-400" />} label="Nombre Completo *" error={errors.name}>
        <input
          type="text"
          value={value.name}
          onChange={(e) => onChange("name", e.target.value)}
          className={`input-dark w-full ${border("name")}`}
          placeholder="Ingresa el nombre completo"
          {...a11y("name")}
        />
      </Field>

      <Field id={id("phone")} icon={<Phone className="w-4 h-4 text-green-400" />} label="Teléfono *" error={errors.phone}>
        <div className="input-group">
          <span className="input-group-prefix">+51</span>
          <input
            type="tel"
            value={value.phone ? formatPhone(value.phone) : ""}
            onChange={(e) => onChange("phone", onlyDigits(e.target.value, 9))}
            className={`input-group-input ${border("phone")}`}
            placeholder="987 654 321"
            {...a11y("phone")}
          />
        </div>
      </Field>

      <Field id={id("ruc")} icon={<FileText className="w-4 h-4 text-yellow-400" />} label="RUC" error={errors.ruc}>
        <input
          type="text"
          inputMode="numeric"
          value={value.ruc ? formatRUC(value.ruc) : ""}
          onChange={(e) => onChange("ruc", onlyDigits(e.target.value, 11))}
          className={`input-dark w-full ${border("ruc")}`}
          placeholder="10 o 20 + 9 dígitos (ej: 10123456789)"
          {...a11y("ruc")}
        />
      </Field>

      <Field id={id("dni")} icon={<IdCard className="w-4 h-4 text-purple-400" />} label="DNI" error={errors.dni}>
        <input
          type="text"
          inputMode="numeric"
          value={value.dni ?? ""}
          onChange={(e) => onChange("dni", onlyDigits(e.target.value, 8))}
          className={`input-dark w-full ${border("dni")}`}
          placeholder="8 dígitos (obligatorio en boletas de más de S/ 700)"
          {...a11y("dni")}
        />
      </Field>

      <Field id={id("address")} icon={<MapPin className="w-4 h-4 text-orange-400" />} label="Dirección" error={errors.address}>
        <input
          type="text"
          value={value.address ?? ""}
          onChange={(e) => onChange("address", e.target.value)}
          className={`input-dark w-full ${border("address")}`}
          placeholder="Opcional (se imprime en la factura)"
          {...a11y("address")}
        />
      </Field>

      <Field id={id("email")} icon={<Mail className="w-4 h-4 text-cyan-400" />} label="Correo" error={errors.email}>
        <input
          type="email"
          value={value.email ?? ""}
          onChange={(e) => onChange("email", e.target.value)}
          className={`input-dark w-full ${border("email")}`}
          placeholder="Opcional"
          {...a11y("email")}
        />
      </Field>
    </div>
  );
}
