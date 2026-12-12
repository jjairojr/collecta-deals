import type { ReactNode } from "react";
import { updateTrade } from "../api";
import { costSavedNote, type CostSaved } from "../costNote";
import { useWrite } from "../useWrite";
import DoneNotice from "./DoneNotice";
import WriteError from "./WriteError";
import { Button } from "./ui/button";

// Cada aviso flutuante tem fundo e sombra próprios, para ler por cima da tabela.
export const FLOATING_NOTICE = "bg-panel shadow-lg shadow-black/40";

// NoticeStack é o canto de baixo da tela de Compras: "Vendido" e "Custo salvo" flutuam
// fora do fluxo da página, então a tabela não se mexe quando eles entram e saem, e um
// não fica em cima do outro. No celular ocupa a largura menos 16 px de cada lado.
export function NoticeStack({ children }: { children: ReactNode }) {
  return <div className="fixed inset-x-4 bottom-4 z-[45] flex flex-col gap-2 sm:left-auto sm:w-[28rem]">{children}</div>;
}

// CostSavedNotice é a linha verde do custo que entrou pela linha do estoque, com
// Desfazer: o custo volta a vazio e o item volta para o filtro "Sem custo".
export default function CostSavedNotice({ saved, onUndone }: { saved: CostSaved; onUndone: () => Promise<void> }) {
  const { busy, failed, write } = useWrite();
  const undo = () =>
    write(async () => {
      await updateTrade(saved.id, { buyBRL: 0 }, saved.game);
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
