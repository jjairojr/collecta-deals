import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";

// Pergunta antes de uma ação que muda muita coisa ou perde o que foi digitado. O foco
// nasce no botão que não muda nada; Esc e clique fora também não mudam nada.
export function ConfirmDialog({
  title,
  children,
  confirm,
  cancel = "Cancelar",
  other,
  stayFirst = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  children?: ReactNode;
  // Sem texto, a janela só informa e fecha.
  confirm?: string;
  cancel?: string;
  // Segunda saída, entre Cancelar e a principal.
  other?: { label: string; onClick: () => void };
  // Sair sem salvar perde trabalho: o botão principal (rosa) passa a ser o de ficar, e o
  // de confirmar fica só com contorno.
  stayFirst?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const safe = useRef<HTMLButtonElement>(null);
  // Sem rolar: na janela mais alta que a tela, o foco esconderia o título.
  useEffect(() => safe.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-outline/60 p-4" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="win sticker-5 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg font-extrabold text-fg">{title}</h2>
        {children && <div className="mt-2 space-y-1 text-sm text-slate-300">{children}</div>}
        {/* O 2º clique de um clique duplo cai na pergunta seguinte, que abre no mesmo lugar:
            sem isto ele a responde antes de ser lida. */}
        <div
          className="mt-5 flex flex-wrap justify-end gap-2"
          onClickCapture={(e) => {
            if (e.detail > 1) {
              e.stopPropagation();
            }
          }}
        >
          <Button ref={safe} variant={stayFirst ? "primary" : "outline"} onClick={onCancel}>
            {confirm ? cancel : "Fechar"}
          </Button>
          {other && (
            <Button variant="outline" onClick={other.onClick}>
              {other.label}
            </Button>
          )}
          {confirm && (
            <Button variant={stayFirst ? "outline" : "primary"} onClick={onConfirm}>
              {confirm}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
