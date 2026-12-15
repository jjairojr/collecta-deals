import type { Order } from "../api";
import { markedNote } from "../orderPosting";
import { cn } from "../lib/utils";

// MarkedNote diz qual pedido acabou de ser marcado: em "A enviar" ele some da lista na hora.
// A caixa fica na página mesmo vazia, senão o leitor de tela não lê o primeiro aviso.
export default function MarkedNote({ ids, orders, onOpen }: { ids: string[]; orders: Order[]; onOpen: (o: Order) => void }) {
  const note = markedNote(ids, orders);
  return (
    <div
      role="status"
      className={cn(
        note
          ? "sticky top-16 z-20 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-[10px] border-2 border-emerald-500 bg-panel px-3 py-2 text-sm font-semibold text-emerald-300"
          : "sr-only",
      )}
    >
      {note && (
        <>
          <p>
            {note.text}
            {note.code && <span className="font-mono">{note.code}</span>}
          </p>
          <button type="button" className="h-11 text-fg underline underline-offset-4 sm:h-8" onClick={() => onOpen(note.order)}>
            Abrir o #{note.order.number}
          </button>
        </>
      )}
    </div>
  );
}
