// src/components/clients/ClientForm.tsx
"use client";

import { useState, useMemo, useCallback } from "react";
import { X } from "lucide-react";
import { createClientSchema, updateClientSchema } from "@/lib/validations/client";
import { fieldErrors, firstErrorField, touchedErrors, validateFields } from "@/lib/form-errors";
import ClientFields, { CLIENT_FIELD_ORDER, clientFieldId } from "./ClientFields";
import type {
  Client,
  CreateClientData,
  UpdateClientData,
  ClientFormErrors,
} from "@/types/client";

interface ClientFormProps {
  client?: Client | null;
  onSubmit: (data: CreateClientData | UpdateClientData) => void;
  onCancel: () => void;
  isLoading?: boolean;
  title?: string;
}

export default function ClientForm({
  client,
  onSubmit,
  onCancel,
  isLoading = false,
  title,
}: ClientFormProps) {
  const isEditing = !!client;

  // Usar key para forzar re-mount cuando client cambie (elimina necesidad de useEffect)
  const clientKey = client ? client.id : "new";

  // Estado del formulario - se resetea automáticamente cuando client cambie por la key
  const [formData, setFormData] = useState<CreateClientData>(() => {
    if (client) {
      return {
        name: client.name || "",
        phone: client.phone || "",
        ruc: client.ruc || "",
        dni: client.dni || "",
        address: client.address || "",
        email: client.email || "",
      };
    }
    return {
      name: "",
      phone: "",
      ruc: "",
      dni: "",
      address: "",
      email: "",
    };
  });

  const [touched, setTouched] = useState<Record<string, boolean>>({});

  // Validación en tiempo real con useMemo (sin useEffect)
  const errors = useMemo<ClientFormErrors>(
    () =>
      touchedErrors(
        validateFields(isEditing ? updateClientSchema : createClientSchema, formData),
        touched
      ),
    [formData, touched, isEditing]
  );

  // Handlers memoizados para performance
  const handleInputChange = useCallback(
    (field: keyof CreateClientData, value: string) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  const handleBlur = useCallback((field: keyof CreateClientData) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  }, []);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();

      // Marcar todos los campos como tocados para mostrar errores
      const allFields = Object.keys(formData) as (keyof CreateClientData)[];
      const allTouched = allFields.reduce(
        (acc, field) => ({ ...acc, [field]: true }),
        {}
      );
      setTouched(allTouched);

      // Validar formulario completo; si falla, llevar el foco al primer campo con error
      const schema = isEditing ? updateClientSchema : createClientSchema;
      const parsed = schema.safeParse(formData);
      if (parsed.success) {
        onSubmit(parsed.data);
        return;
      }
      const field = firstErrorField(fieldErrors(parsed.error), CLIENT_FIELD_ORDER);
      if (field) document.getElementById(clientFieldId("client-form", field))?.focus();
    },
    [formData, isEditing, onSubmit]
  );


  return (
    <div key={clientKey} className="card-dark-strong p-4 md:p-6 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 md:mb-6">
        <h2 className="text-lg md:text-2xl font-bold text-slate-100">
          {title || (isEditing ? "Editar Cliente" : "Nuevo Cliente")}
        </h2>
        <button
          onClick={onCancel}
          className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
          disabled={isLoading}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <ClientFields
          idPrefix="client-form"
          value={formData}
          onChange={handleInputChange}
          onBlur={handleBlur}
          errors={errors}
          disabled={isLoading}
        />

        {/* Información adicional */}
        {isEditing && client && (
          <div className="glass-dark p-4 rounded-lg border border-slate-600">
            <h3 className="text-sm font-medium text-slate-200 mb-2">
              Información Adicional
            </h3>
            <div className="grid grid-cols-2 gap-4 text-xs text-slate-400">
              <div>
                <span className="font-medium">Equipos registrados:</span>
                <span className="ml-2">{client.equipmentCount || 0}</span>
              </div>
              <div>
                <span className="font-medium">Última visita:</span>
                <span className="ml-2">{client.lastVisit || "Nunca"}</span>
              </div>
            </div>
          </div>
        )}

        {/* Botones */}
        <div className="flex gap-4 pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-100 py-3 px-4 rounded-xl transition-colors disabled:opacity-50"
            disabled={isLoading}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="btn-primary-dark flex-1 py-3 px-4 rounded-xl disabled:opacity-50"
            disabled={isLoading}
          >
            {isLoading ? (
              <div className="flex items-center justify-center space-x-2">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                <span>{isEditing ? "Actualizando..." : "Creando..."}</span>
              </div>
            ) : isEditing ? (
              "Actualizar Cliente"
            ) : (
              "Crear Cliente"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
