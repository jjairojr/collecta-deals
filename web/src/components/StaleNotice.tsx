import { useContext } from "react";
import { StaleContext } from "../staleList";
import LoadError from "./LoadError";
import { TableCell, TableRow } from "./ui/table";

// StaleNotice aparece onde a gravação foi feita quando ela entrou, ou pode ter entrado, mas
// a lista não foi relida. at é o mesmo texto passado a saved().
export default function StaleNotice({ at, className }: { at: string; className?: string }) {
  const stale = useContext(StaleContext);
  if (stale?.at !== at) {
    return null;
  }
  return (
    <LoadError className={className} onRetry={stale.refresh} retry="Atualizar a lista" retrying="Atualizando…">
      {stale.unsure
        ? "A última gravação pode ter entrado, e a lista está desatualizada. Atualize antes de repetir."
        : "A gravação entrou, mas a lista está desatualizada. Atualize antes de mudar de novo."}
    </LoadError>
  );
}

// StaleRow é o aviso logo abaixo da linha do item. A tabela rola de lado no celular: o
// aviso fica preso à esquerda, dentro da parte que aparece.
export function StaleRow({ at, colSpan }: { at: string; colSpan: number }) {
  const stale = useContext(StaleContext);
  if (stale?.at !== at) {
    return null;
  }
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan}>
        <StaleNotice at={at} className="sticky left-3 w-fit max-w-[min(100%,calc(100vw-6rem))]" />
      </TableCell>
    </TableRow>
  );
}
