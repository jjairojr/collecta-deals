import { Fragment, useEffect, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { listSyncQueue, markSyncDone, retrySync, type SyncStatus, type SyncTask } from "../api";
import { dayLabel } from "../format";
import { StaleContext, useListReader } from "../staleList";
import { countByStatus, syncFirstTab } from "../syncCount";
import { useWrite } from "../useWrite";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { StaleRow } from "./StaleNotice";
import WriteError from "./WriteError";
import { Chip } from "./ui/chip";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const statusLabels: Record<SyncStatus, string> = {
  pending: "Pendentes",
  error: "Com erro",
  done: "Feitas",
};

const actionLabels: Record<SyncTask["action"], string> = {
  remove: "Tirar",
  restore: "Devolver",
};

const targetLabels: Record<SyncTask["target"], string> = {
  liga: "Liga",
  myp: "MyP",
};

export default function SyncQueuePage() {
  const [tasks, setTasks] = useState<SyncTask[]>([]);
  const [status, setStatus] = useState<SyncStatus>("pending");
  const [loaded, setLoaded] = useState(false);
  const firstRead = useRef(false);
  const { error, stale, load, saved } = useListReader(
    listSyncQueue,
    (r) => {
      setTasks(r.tasks);
      // Na 1ª leitura, abre em "Com erro" quando houver: é o que ainda está à venda na Liga
      // sem ninguém tirar. Depois, a aba é a que a pessoa escolheu.
      if (!firstRead.current) {
        firstRead.current = true;
        setStatus(syncFirstTab(countByStatus(r.tasks)));
      }
      setLoaded(true);
    },
    "Tente de novo em instantes.",
  );

  useEffect(() => {
    load();
  }, [load]);

  const loadError = error && <LoadError onRetry={load}>{`Não carregou a fila. ${error}`}</LoadError>;
  if (!loaded) {
    return loadError || <EmptyState>Carregando a fila…</EmptyState>;
  }

  const counts = countByStatus(tasks);
  const visible = tasks.filter((t) => t.status === status);

  return (
    <StaleContext.Provider value={stale}>
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate-400">
        Toda saída de estoque fora da Liga (balcão, site, MyP, baixa sem venda) de um item que está na Liga vira uma
        pendência aqui. A rotina de baixa de vendas tira da Liga e marca como feita; se você já acertou na mão, marque
        como feita.
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(statusLabels) as SyncStatus[]).map((s) => (
          <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
            {statusLabels[s]} · {counts[s]}
          </Chip>
        ))}
      </div>
      {loadError}
      {visible.length === 0 ? (
        <EmptyState>
          {status === "pending" ? "Nada para sincronizar com a Liga." : `Nenhuma tarefa ${statusLabels[status].toLowerCase()}.`}
        </EmptyState>
      ) : (
        <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Item</TableHead>
                <TableHead>Jogo</TableHead>
                <TableHead>Ação</TableHead>
                <TableHead className="text-right">Un.</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead>Quando</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((t) => (
                <Fragment key={t.id}>
                  <TaskRow task={t} onChanged={() => saved(t.id)} />
                  <StaleRow at={t.id} colSpan={7} />
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
    </StaleContext.Provider>
  );
}

function TaskRow({ task: t, onChanged }: { task: SyncTask; onChanged: () => Promise<void> }) {
  const { busy, failed, write } = useWrite();
  const act = (fn: (id: string) => Promise<SyncTask>) =>
    write(async () => {
      await fn(t.id);
      await onChanged();
    });

  return (
    <TableRow>
      <TableCell>
        <div className="truncate text-slate-100">{t.name}</div>
        <div className="truncate text-[10px] text-slate-500">
          {[t.number, t.variant, t.condition].filter(Boolean).join(" · ")}
        </div>
        {t.error && (
          <div className="mt-1 max-w-md whitespace-pre-wrap break-words text-xs font-medium text-rose-200">
            Erro: {t.error}
          </div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-[11px] text-slate-400">{t.game}</TableCell>
      <TableCell className="whitespace-nowrap text-xs text-slate-200">
        {actionLabels[t.action]} da {targetLabels[t.target]}
      </TableCell>
      <TableCell className="text-right tabular-nums text-slate-200">{t.qty}</TableCell>
      <TableCell className="text-[11px] text-slate-400">{t.reason}</TableCell>
      <TableCell className="whitespace-nowrap text-[11px] text-slate-500">
        {dayLabel(t.createdAt.slice(0, 10))}
        {t.doneAt && t.status === "done" ? ` · feita ${dayLabel(t.doneAt.slice(0, 10))}` : ""}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          {t.status !== "done" && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              title="Marcar como feita (acertei na Liga na mão)"
              onClick={() => act(markSyncDone)}
            >
              <Check className="h-4 w-4" />
            </Button>
          )}
          {t.status !== "pending" && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              title="Voltar para pendente"
              onClick={() => act(retrySync)}
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
        </div>
        <WriteError className="ml-auto mt-1 w-[220px]">{failed}</WriteError>
      </TableCell>
    </TableRow>
  );
}
