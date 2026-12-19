import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { listVaults, setVaultPlace, type Vault, type VaultList } from "../api";
import { brl, dayOf } from "../format";
import { StaleContext, useListReader } from "../staleList";
import { useWrite } from "../useWrite";
import {
  badgeText,
  byPlace,
  byText,
  cleanPlace,
  deadlineText,
  maxPlace,
  noPlace,
  onlyOverdue,
  places,
  toneOf,
  warningText,
} from "../vaults";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import WriteError from "./WriteError";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Chip } from "./ui/chip";
import { Input } from "./ui/input";

// Tela Cofres (lote 258): o que cada cliente deixou guardado na loja, com o prazo e o
// local. Os avisos de 45 e 55 dias ficam só aqui e em /conta/cofre: nada vai ao cliente.
export default function CofresPage() {
  const [data, setData] = useState<VaultList | null>(null);
  const [place, setPlace] = useState("");
  const [text, setText] = useState("");
  const { error, stale, load, saved } = useListReader(listVaults, setData, "Tente de novo em instantes.");

  useEffect(() => {
    load();
  }, [load]);

  const loadError = error && <LoadError onRetry={load}>{`Não carregou os cofres. ${error}`}</LoadError>;
  if (!data) {
    return loadError || <EmptyState>Carregando os cofres…</EmptyState>;
  }

  const used = places(data.vaults);
  const unplaced = data.vaults.filter((v) => !v.place.trim()).length;
  const visible = byText(byPlace(data.vaults, place), text);
  const overdue = data.vaults.filter((v) => v.overdue).length;
  const total = data.vaults.reduce((n, v) => n + v.pixBRL, 0);

  return (
    <StaleContext.Provider value={stale}>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-slate-400">
          Pedidos pagos que o cliente pediu para guardar. Ficam até {data.keepDays} dias; os avisos de{" "}
          {data.warnDays.join(" e ")} dias aparecem só aqui e na conta do cliente no site. O envio sai quando ele toca em
          “Enviar meu cofre”; a retirada na loja é marcar o pedido como entregue.
        </p>
        {!data.enabled && (
          <p className="max-w-2xl rounded-[8px] border-2 border-outline/40 bg-raised px-3 py-2 text-[12px] text-slate-300">
            O cofre está desligado no site: ninguém consegue guardar pedido novo. Os que já estão guardados seguem aqui.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-semibold text-fg">
            {data.vaults.length} {data.vaults.length === 1 ? "cofre" : "cofres"} · {brl(total)} no Pix
          </span>
          {overdue > 0 && <Badge variant="rose">{overdue} vencido{overdue === 1 ? "" : "s"}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={place === ""} onClick={() => setPlace("")}>
            Todos · {data.vaults.length}
          </Chip>
          {overdue > 0 && (
            <Chip active={place === onlyOverdue} onClick={() => setPlace(onlyOverdue)}>
              Vencidos · {overdue}
            </Chip>
          )}
          {used.map((p) => (
            <Chip key={p} active={place === p} onClick={() => setPlace(p)}>
              {p} · {byPlace(data.vaults, p).length}
            </Chip>
          ))}
          {unplaced > 0 && (
            <Chip active={place === noPlace} onClick={() => setPlace(noPlace)}>
              Sem local · {unplaced}
            </Chip>
          )}
          <div className="w-full sm:ml-auto sm:max-w-[260px]">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Buscar cliente, carta, pedido ou local"
              aria-label="Buscar cliente, carta, pedido ou local"
              className="h-8 text-xs max-sm:h-11"
            />
          </div>
        </div>
        {loadError}
        {visible.length === 0 ? (
          <EmptyState>
            {data.vaults.length === 0
              ? "Nenhum pedido guardado. Eles aparecem aqui quando o cliente escolhe “Guardar no meu cofre” e paga."
              : "Nenhum cofre com esse filtro."}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {visible.map((v) => (
              <VaultCard
                key={v.collectaUserId}
                vault={v}
                keepDays={data.keepDays}
                warnDays={data.warnDays}
                onChanged={() => saved(v.collectaUserId)}
              />
            ))}
          </div>
        )}
      </div>
    </StaleContext.Provider>
  );
}

const toneCard = {
  overdue: "border-rose-500/70 bg-rose-500/10",
  late: "border-rose-400/60 bg-panel",
  warn: "border-amber-400/60 bg-panel",
  ok: "border-outline bg-panel",
} as const;
const toneText = { overdue: "text-rose-300", late: "text-rose-300", warn: "text-amber-300", ok: "text-slate-400" } as const;

function VaultCard({
  vault: v,
  keepDays,
  warnDays,
  onChanged,
}: {
  vault: Vault;
  keepDays: number;
  warnDays: number[];
  onChanged: () => Promise<void>;
}) {
  const { busy, failed, write } = useWrite();
  const [editing, setEditing] = useState(false);
  const [place, setPlace] = useState(v.place);
  const tone = toneOf(v, warnDays);
  const warn = warningText(v, keepDays);
  const items = v.orders.reduce((n, o) => n + o.itemCount, 0);

  const save = async () => {
    const ok = await write(async () => {
      await setVaultPlace(v.collectaUserId, cleanPlace(place));
      await onChanged();
    });
    if (ok) {
      setEditing(false);
    }
  };

  return (
    <div className={`sticker sticker-sm rounded-[12px] border-2 p-4 ${toneCard[tone]}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg">{v.name || "Cliente"}</span>
        <span className="text-[11px] text-slate-500">
          · {v.orders.length} {v.orders.length === 1 ? "pedido" : "pedidos"} · {items} {items === 1 ? "item" : "itens"} ·{" "}
          {brl(v.pixBRL)} no Pix
        </span>
        {tone === "overdue" && (
          <Badge variant="rose" className="bg-rose-600 text-white">
            {badgeText(v, keepDays)}
          </Badge>
        )}
        {tone !== "overdue" && tone !== "ok" && (
          <Badge variant={tone === "late" ? "rose" : "amber"}>{badgeText(v, keepDays)}</Badge>
        )}
      </div>
      <div className={`mt-1 text-[12px] ${toneText[tone]}`}>
        {deadlineText(v, keepDays)}
        {v.until && ` · prazo ${dayOf(v.until)}`}
        {warn && ` · ${warn}`}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <MapPin className="size-3.5 text-slate-500" />
        {editing ? (
          <>
            <div className="w-full sm:max-w-[280px]">
              <Input
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                maxLength={maxPlace}
                disabled={busy}
                placeholder="Onde está guardado? Ex.: pasta 3, gaveta B"
                aria-label="Local do cofre"
                className="h-8 text-xs max-sm:h-11"
                autoFocus
              />
            </div>
            <Button size="sm" variant="primary" disabled={busy} onClick={save} className="max-sm:h-11">
              Salvar local
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              whileStale
              className="max-sm:h-11"
              onClick={() => {
                setEditing(false);
                setPlace(v.place);
              }}
            >
              Cancelar
            </Button>
          </>
        ) : (
          <>
            <span className={`text-[12px] ${v.place ? "text-slate-200" : "italic text-slate-500"}`}>
              {v.place || "Sem local"}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              className="max-sm:h-11"
              onClick={() => {
                setPlace(v.place);
                setEditing(true);
              }}
            >
              {v.place ? "Mudar local" : "Dar local"}
            </Button>
          </>
        )}
      </div>
      <WriteError className="mt-2">{failed}</WriteError>

      <ul className="mt-3 space-y-2">
        {v.orders.map((o) => (
          <li key={o.id} className="rounded-[8px] border-2 border-outline/40 bg-raised px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span className="font-semibold text-slate-200">Pedido #{o.number}</span>
              <span>· pago {dayOf(o.paidAt)}</span>
              <span>· {brl(o.pixBRL)} no Pix</span>
              {o.overdue && <span className="text-rose-300">· vencido</span>}
            </div>
            <ul className="mt-1 space-y-0.5">
              {o.lines.map((l, i) => (
                <li key={i} className="text-[12px] text-slate-300">
                  {l.qty}× {l.name}
                  {l.meta && <span className="text-slate-500"> · {l.meta}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
