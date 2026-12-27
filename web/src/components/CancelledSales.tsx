import { useEffect, useMemo, useState } from "react";
import { listCancellations, type CancellationRow } from "../api";
import { cancelledDay, cancelledEmpty, filterCancelled, optionShort, saleFacts } from "../cancelSale";
import { channelLabels } from "../ligasales";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

// CancelledSales é a aba "Canceladas" das vendas (G1331): só leitura, com quem,
// quando, motivo e opção. Usa o período, os canais e a busca da tela. onLoaded passa
// a lista à tela, que conta as canceladas nos chips e nos cartões.
export default function CancelledSales({
  from,
  channels,
  q,
  onLoaded,
}: {
  from: string;
  channels: string[];
  q: string;
  onLoaded?: (rows: CancellationRow[]) => void;
}) {
  const [rows, setRows] = useState<CancellationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    listCancellations().then(
      (r) => live && setRows(r.cancellations),
      (e: unknown) => live && setError(e instanceof Error ? e.message : "falha ao carregar as canceladas"),
    );
    return () => {
      live = false;
    };
  }, [tries]);

  useEffect(() => {
    if (rows) {
      onLoaded?.(rows);
    }
  }, [rows, onLoaded]);

  const visible = useMemo(() => filterCancelled(rows ?? [], { from, channels, q }), [rows, from, channels, q]);
  const empty = useMemo(() => cancelledEmpty(rows ?? [], { from, channels, q }), [rows, from, channels, q]);

  if (error) {
    return <LoadError onRetry={async () => setTries((n) => n + 1)}>{`Não carregou as canceladas. ${error}`}</LoadError>;
  }
  if (rows === null) {
    return <EmptyState>Carregando canceladas…</EmptyState>;
  }
  if (empty) {
    return <EmptyState hint={empty.hint}>{empty.text}</EmptyState>;
  }
  return (
    <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
      <Table className="min-w-[900px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Cancelada em</TableHead>
            <TableHead>Item</TableHead>
            <TableHead>Canal</TableHead>
            <TableHead className="text-right">Valor</TableHead>
            <TableHead>Opção</TableHead>
            <TableHead>Motivo</TableHead>
            <TableHead>Quem</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((c) => {
            const facts = Object.fromEntries(saleFacts(c.sale).map((f) => [f.label, f.value]));
            return (
              <TableRow key={`${c.game}:${c.saleID}`}>
                <TableCell className="whitespace-nowrap">{cancelledDay(c.at)}</TableCell>
                <TableCell>
                  <div className="font-semibold text-slate-100">{facts.Produto}</div>
                  <div className="text-[11px] text-slate-500">
                    {c.gameName} · venda de {facts.Data}
                  </div>
                </TableCell>
                <TableCell>{channelLabels[c.sale.channel ?? "outros"] ?? "Outros"}</TableCell>
                <TableCell className="text-right">{facts.Valor}</TableCell>
                <TableCell>{optionShort[c.option] ?? c.option}</TableCell>
                <TableCell className="max-w-[16rem] break-words">{c.reason}</TableCell>
                <TableCell>{c.by || "—"}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
