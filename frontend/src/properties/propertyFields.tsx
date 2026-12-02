import { useId, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
import type { EditableStatus, PropertyStatus } from "../api/properties";

export interface FieldOption {
  value: string | number;
  label: string;
}

export function labelOptions(labels: Readonly<Record<string, string>>): FieldOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

export function FieldSelect({
  label,
  options,
  placeholder,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  options: readonly FieldOption[];
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      <select {...props} id={id} className="form-input disabled:bg-slate-100">
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(({ value, label: optionLabel }) => (
          <option key={value} value={value}>{optionLabel}</option>
        ))}
      </select>
    </div>
  );
}

export function FieldInput({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      <input {...props} id={id} className="form-input" />
    </div>
  );
}

export const statusActions: Record<PropertyStatus, readonly { value: EditableStatus; label: string }[]> = {
  available: [{ value: "reserved", label: "Reserve" }],
  reserved: [
    { value: "available", label: "Release reservation" },
    { value: "off_market", label: "Take off market" },
  ],
  off_market: [{ value: "reserved", label: "Return to Reserved" }],
  sold: [],
};

export function formatPropertyPrice(price: string) {
  const [whole, fraction = "00"] = price.split(".");
  return `EGP ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}
