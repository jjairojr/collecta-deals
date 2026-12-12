import { useEffect, useRef, type ReactNode } from "react";
import { updateTrade } from "../api";
import { COST_SAVED_MS, costSavedNote, type CostSaved } from "../costNote";
import { useWrite } from "../useWrite";
import DoneNotice from "./DoneNotice";
import WriteError from "./WriteError";
import { Button } from "./ui/button";

// Cada aviso flutuante tem fundo e sombra próprios, para ler por cima da tabela.
export const FLOATING_NOTICE = "bg-panel shadow-lg shadow-black/40";

// NoticeStack é o canto de baixo da tela de Compras: "Vendido" e "Custo salvo" flutuam
// fora do fluxo da página, então a tabela não se mexe quando eles entram e saem, e um
// não fica em cima do outro. No celular ocupa a largura menos 16 px de cada lado.
// Mouse ou foco dentro dele pausa a contagem dos avisos de custo (onPause).
export function NoticeStack({ children, onPause }: { children: ReactNode; onPause?: (paused: boolean) => void }) {
  return (
    <div
      className="fixed inset-x-4 bottom-4 z-[45] flex flex-col gap-2 sm:left-auto sm:w-[28rem]"
      onMouseEnter={() => onPause?.(true)}
      onMouseLeave={() => onPause?.(false)}
      onFocus={() => onPause?.(true)}
      onBlur={() => onPause?.(false)}
    >
      {children}
    </div>
  );
}

// undoCost zera o custo só daquele item; a linha volta para "Sem custo".
export function undoCost(saved: CostSaved) {
  return updateTrade(saved.id, { buyBRL: 0 }, saved.game);
}

// useCountdown chama onDone depois de ms, contando só enquanto não está pausado.
function useCountdown(ms: number, paused: boolean, onDone: () => void) {
  const left = useRef(ms);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (paused) {
      return;
    }
    const start = Date.now();
    const id = window.setTimeout(() => done.current(), left.current);
    return () => {
      window.clearTimeout(id);
      left.current = Math.max(0, left.current - (Date.now() - start));
    };
  }, [paused]);
}

// CostSavedNotice é a linha verde de um custo que entrou pela linha do estoque, com o
// próprio Desfazer e os próprios 8 s. Desfazendo ou com erro na tela, o tempo para.
export default function CostSavedNotice({
  saved,
  paused = false,
  onExpired,
  onUndone,
}: {
  saved: CostSaved;
  paused?: boolean;
  onExpired: () => void;
  onUndone: () => Promise<void>;
}) {
  const { busy, failed, write } = useWrite();
  useCountdown(COST_SAVED_MS, paused || busy || failed !== null, onExpired);
  const undo = () =>
    write(async () => {
      await undoCost(saved);
      await onUndone();
    });
  return (
    <DoneNotice
      className={`${FLOATING_NOTICE} flex-nowrap justify-between`}
      detail={failed ? <WriteError>{failed}</WriteError> : undefined}
      action={
        <Button variant="outline" size="sm" className="shrink-0" onClick={undo} disabled={busy}>
          {busy ? "Desfazendo…" : "Desfazer"}
        </Button>
      }
    >
      {costSavedNote(saved)}
    </DoneNotice>
  );
}
