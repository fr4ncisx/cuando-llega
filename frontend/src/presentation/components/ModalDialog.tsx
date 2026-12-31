"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

export interface ModalDialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  closeLabel?: string;
  dismissible?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
}

export function ModalDialog({
  open,
  title,
  description,
  onClose,
  closeLabel = "Cerrar",
  dismissible = true,
  children,
  footer,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const openRef = useRef(open);
  const titleId = useId();
  const descriptionId = useId();

  onCloseRef.current = onClose;
  openRef.current = open;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.returnValue = "";
      dialog.close();
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !dismissible) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    let startedOutside = false;
    const isOutsideRect = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    const handlePointerDown = (event: PointerEvent) => {
      startedOutside = isOutsideRect(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (startedOutside && isOutsideRect(event) && openRef.current) {
        onCloseRef.current();
      }
      startedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, [dismissible]);

  return (
    <dialog
      ref={dialogRef}
      closedby={dismissible ? "any" : "closerequest"}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className="cl-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (openRef.current) {
          onCloseRef.current();
        }
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        if (openRef.current) {
          onCloseRef.current();
        }
      }}
    >
      <div className="flex flex-col gap-6 p-6">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <h2 id={titleId} className="font-display text-lg font-bold leading-snug text-[var(--cl-text)]">
              {title}
            </h2>
            {dismissible ? (
              <button
                type="button"
                onClick={() => onCloseRef.current()}
                aria-label={closeLabel}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] text-[var(--cl-text)] hover:border-[var(--cl-accent)] active:scale-95"
              >
                <X aria-hidden="true" className="h-5 w-5" strokeWidth={2.1} />
              </button>
            ) : null}
          </div>
          {description ? (
            <p id={descriptionId} className="text-sm leading-relaxed text-[var(--cl-muted)]">
              {description}
            </p>
          ) : null}
        </div>

        {children ? <div className="flex flex-col gap-6">{children}</div> : null}

        {footer ? (
          <div className={children ? "border-t border-[var(--cl-border)]/25 pt-5" : ""}>{footer}</div>
        ) : null}
      </div>
    </dialog>
  );
}
