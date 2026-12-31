"use client";

import { ModalDialog } from "./ModalDialog";

interface ConsentPromptDialogProps {
  open: boolean;
  onChoice: (choice: "accepted" | "rejected") => void;
}

export function ConsentPromptDialog({ open, onChoice }: ConsentPromptDialogProps) {
  return (
    <ModalDialog
      open={open}
      dismissible={false}
      title="¿Querés ayudar a mejorar los horarios?"
      description="Si aceptás, anotamos sin identificarte qué terminal consultaste y a qué hora. Así detectamos cuándo viaja más gente. Nunca pedimos tu nombre ni tu ubicación. Podés cambiar tu elección en cualquier momento desde Más > Privacidad."
      onClose={() => onChoice("rejected")}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => onChoice("rejected")}
            className="min-h-[48px] rounded-xl border border-[var(--cl-border)]/80 bg-[var(--cl-bg)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
          >
            No, gracias
          </button>
          <button
            type="button"
            onClick={() => onChoice("accepted")}
            className="min-h-[48px] rounded-xl border border-[var(--cl-border)]/80 bg-[var(--cl-bg)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
          >
            Sí, aceptar
          </button>
        </div>
      }
    />
  );
}
