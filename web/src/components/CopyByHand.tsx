import { useEffect, useRef } from "react";
import { cn } from "../lib/utils";

// O navegador não deixou copiar: avisa e mostra o texto já selecionado.
export default function CopyByHand({ text, className }: { text: string; className?: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, [text]);
  return (
    <div
      className={cn("space-y-2 rounded-[14px] border-2 border-rose-900/50 bg-rose-950/30 px-4 py-3 text-sm text-rose-200", className)}
    >
      <p role="alert">Não copiou. O texto abaixo está selecionado: copie por ele.</p>
      <textarea
        ref={box}
        readOnly
        value={text}
        rows={Math.min(12, text.split("\n").length + 1)}
        onFocus={(e) => e.currentTarget.select()}
        aria-label="Texto para copiar"
        className="w-full rounded-[10px] border-2 border-outline bg-panel px-3 py-2 text-sm text-slate-100"
      />
    </div>
  );
}
