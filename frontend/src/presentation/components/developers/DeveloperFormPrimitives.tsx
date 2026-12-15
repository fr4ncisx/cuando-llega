import { AlertCircle } from "lucide-react";

export function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-[var(--cl-accent)]">
      *
    </span>
  );
}

export function FieldError({ id, message }: Readonly<{ id: string; message?: string }>) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="flex items-center gap-1.5 text-[11px] font-medium leading-snug text-[var(--cl-danger)]">
      <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}
