import { Fragment, useEffect, useState } from "react";
import { Coins, Pencil, Plus, Ticket, Trash2, X } from "lucide-react";
import { createPromo, deletePromo, listPromos, updatePromo, type Promo, type PromoInput, type PromoKind } from "../api";
import { brl2, dayLabel } from "../format";
import { moneyOf, moneyText, optionalMoneyOf } from "../money";
import { StaleContext, useListReader, useStale } from "../staleList";
import { useWrite } from "../useWrite";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import StaleNotice, { StaleRow } from "./StaleNotice";
import WriteError from "./WriteError";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Kpi, missingOf } from "./ui/kpi";
import { MoneyInput } from "./ui/money-input";
import { Select } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

function centsText(c: number | undefined): string {
  return c ? moneyText(c / 100) : "";
}

function discountLabel(p: PromoInput): string {
  const where = p.novidadesHoras ? "nas novidades" : "nos itens";
  return p.kind === "fixed" ? `${brl2((p.valueCents ?? 0) / 100)} ${where}` : `${(p.percentBps ?? 0) / 100}% ${where}`;
}

// Horas de novidade digitadas no painel: inteiro de 1 a 720.
function novidadesHorasOf(text: string): number {
  const t = text.trim();
  const n = /^\d+$/.test(t) ? Number(t) : NaN;
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error("Horas de novidade precisam ser um número inteiro maior que zero.");
  }
  if (n > 720) {
    throw new Error("Horas de novidade vão até 720 (30 dias).");
  }
  return n;
}

function rulesLabel(p: PromoInput): string {
  return [
    p.novidadesHoras ? `só novidades (${p.novidadesHoras} h)` : "",
    p.firstOrderOnly ? "só 1ª compra" : "",
    p.minItemsCents ? `pedido a partir de ${brl2(p.minItemsCents / 100)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function validityLabel(p: PromoInput): string {
  if (p.validFrom && p.validUntil) {
    return `${dayLabel(p.validFrom)} a ${dayLabel(p.validUntil)}`;
  }
  if (p.validFrom) {
    return `a partir de ${dayLabel(p.validFrom)}`;
  }
  if (p.validUntil) {
    return `até ${dayLabel(p.validUntil)}`;
  }
  return "sem prazo";
}

export default function PromosPage() {
  const [promos, setPromos] = useState<Promo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { error, stale, load, saved } = useListReader(
    listPromos,
    (r) => {
      setPromos(r.promos);
      setLoaded(true);
    },
    "Tente de novo em instantes.",
  );
  const [editing, setEditing] = useState<Promo | "new" | null>(null);

  useEffect(() => {
    load();
  }, [load]);

  const missing = missingOf(loaded, error !== null);
  if (missing === "loading") {
    return <EmptyState>Carregando cupons…</EmptyState>;
  }

  const active = promos.filter((p) => p.active).length;
  const uses = promos.reduce((s, p) => s + p.uses, 0);
  const discount = promos.reduce((s, p) => s + p.discountBRL, 0);
  const revenue = promos.reduce((s, p) => s + p.revenueBRL, 0);

  return (
    <StaleContext.Provider value={stale}>
    <div className="space-y-6">
      <p className="max-w-2xl text-sm text-slate-400">
        Códigos de desconto que o cliente digita no checkout da vitrine. Valem só nos itens, nunca no frete, exigem
        login e não acumulam com os cupons de indicação do app. Um cupom que já foi usado não pode ser excluído:
        desative.
      </p>

      <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
        <Kpi icon={<Ticket className="h-5 w-5" />} label="Cupons ativos" value={String(active)} missing={missing} sub={`${promos.length} no total`} />
        <Kpi icon={<Ticket className="h-5 w-5" />} label="Usos" value={String(uses)} missing={missing} sub="pedidos com cupom" />
        <Kpi icon={<Coins className="h-5 w-5" />} label="Desconto dado" value={brl2(discount)} missing={missing} sub="somando todos os cupons" />
        <Kpi icon={<Coins className="h-5 w-5" />} label="Vendido com cupom" value={brl2(revenue)} missing={missing} sub="total pago nesses pedidos" />
      </div>

      {error && <LoadError onRetry={load}>{`Não carregou os cupons. ${error}`}</LoadError>}

      {editing === null && (
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            Novo cupom
          </Button>
        </div>
      )}

      {editing !== null && (
        <PromoForm
          initial={editing === "new" ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await saved("form");
          }}
        />
      )}
      <StaleNotice at="form" />

      {missing ? null : promos.length === 0 ? (
        <EmptyState hint="clique em Novo cupom">Nenhum cupom criado ainda.</EmptyState>
      ) : (
        <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Código</TableHead>
                <TableHead>Desconto</TableHead>
                <TableHead>Regras</TableHead>
                <TableHead>Validade</TableHead>
                <TableHead className="text-right">Usos</TableHead>
                <TableHead className="text-right">Desconto dado</TableHead>
                <TableHead>Ativo</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {promos.map((p) => (
                <Fragment key={p.code}>
                  <PromoRow promo={p} onEdit={() => setEditing(p)} onChanged={() => saved(p.code)} />
                  <StaleRow at={p.code} colSpan={8} />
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

function PromoRow({ promo: p, onEdit, onChanged }: { promo: Promo; onEdit: () => void; onChanged: () => Promise<void> }) {
  const { busy, failed, write } = useWrite();
  const stale = useStale();

  const run = (work: () => Promise<unknown>) =>
    write(async () => {
      await work();
      await onChanged();
    });

  const remove = () => {
    if (window.confirm(`Excluir o cupom ${p.code}? Isso não pode ser desfeito.`)) {
      run(() => deletePromo(p.code));
    }
  };

  return (
    <TableRow className={p.active ? undefined : "opacity-60"}>
      <TableCell>
        <div className="font-mono font-semibold text-slate-100">{p.code}</div>
        {p.notes && <div className="truncate text-[10px] text-slate-500">{p.notes}</div>}
      </TableCell>
      <TableCell className="whitespace-nowrap text-xs text-slate-200">{discountLabel(p)}</TableCell>
      <TableCell className="text-[11px] text-slate-400">{rulesLabel(p) || "—"}</TableCell>
      <TableCell className="whitespace-nowrap text-[11px] text-slate-400">{validityLabel(p)}</TableCell>
      <TableCell className="text-right tabular-nums text-slate-200">
        {p.uses}
        {p.maxUses ? <span className="text-slate-500"> / {p.maxUses}</span> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums text-slate-200">{brl2(p.discountBRL)}</TableCell>
      <TableCell>
        <button
          type="button"
          disabled={busy || stale}
          onClick={() => run(() => updatePromo(p.code, { active: !p.active }))}
          title={p.active ? "Ativo — clique para desativar" : "Inativo — clique para ativar"}
          className={`rounded-[8px] border-2 border-outline px-2 py-1 text-xs font-bold disabled:opacity-50 ${
            p.active
              ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
              : "bg-panel text-slate-400 hover:text-slate-200"
          }`}
        >
          {p.active ? "Ativo" : "Inativo"}
        </button>
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" disabled={busy} title="Editar cupom" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || p.uses > 0}
            title={p.uses > 0 ? "Já foi usado: desative em vez de excluir" : "Excluir cupom"}
            onClick={remove}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        <WriteError className="ml-auto mt-1 w-[220px]">{failed}</WriteError>
      </TableCell>
    </TableRow>
  );
}

function PromoForm({
  initial,
  onCancel,
  onSaved,
}: {
  initial?: Promo;
  onCancel: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [code, setCode] = useState(initial?.code ?? "");
  const [kind, setKind] = useState<PromoKind>(initial?.kind ?? "percent");
  const [percent, setPercent] = useState(initial?.percentBps ? String(initial.percentBps / 100).replace(".", ",") : "");
  const [value, setValue] = useState(centsText(initial?.valueCents));
  const [firstOrderOnly, setFirstOrderOnly] = useState(initial?.firstOrderOnly ?? false);
  const [minItems, setMinItems] = useState(centsText(initial?.minItemsCents));
  const [validFrom, setValidFrom] = useState(initial?.validFrom ?? "");
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? "");
  const [maxUses, setMaxUses] = useState(initial?.maxUses ? String(initial.maxUses) : "");
  const [onlyNew, setOnlyNew] = useState(Boolean(initial?.novidadesHoras));
  const [newHours, setNewHours] = useState(String(initial?.novidadesHoras || 48));
  const [active, setActive] = useState(initial?.active ?? true);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const { busy: saving, failed, write } = useWrite();

  const submit = async () => {
    await write(async () => {
      const body: PromoInput = {
        code: code.trim().toUpperCase(),
        kind,
        percentBps: kind === "percent" ? Math.round(moneyOf("Desconto", percent) * 100) : 0,
        valueCents: kind === "fixed" ? Math.round(moneyOf("Desconto", value) * 100) : 0,
        firstOrderOnly,
        minItemsCents: Math.round(optionalMoneyOf("Pedido mínimo", minItems) * 100),
        validFrom,
        validUntil,
        maxUses: Math.floor(optionalMoneyOf("Limite de usos", maxUses)),
        novidadesHoras: onlyNew ? novidadesHorasOf(newHours) : 0,
        active,
        notes: notes.trim(),
      };
      if (initial) {
        await updatePromo(initial.code, body);
      } else {
        await createPromo(body);
      }
      await onSaved();
    });
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
        <Field label="Código">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ex.: NATAL10"
            disabled={Boolean(initial)}
          />
        </Field>
        <Field label="Tipo de desconto">
          <Select value={kind} onChange={(e) => setKind(e.target.value === "fixed" ? "fixed" : "percent")}>
            <option value="percent">Percentual</option>
            <option value="fixed">Valor fixo R$</option>
          </Select>
        </Field>
        {kind === "percent" ? (
          <Field label="Desconto %">
            <Input value={percent} onChange={(e) => setPercent(e.target.value)} inputMode="decimal" placeholder="10" />
          </Field>
        ) : (
          <Field label="Desconto R$">
            <MoneyInput reserveNote value={value} onChange={setValue} placeholder="25,00" />
          </Field>
        )}
        <Field label="Pedido mínimo R$ (itens)">
          <MoneyInput reserveNote value={minItems} onChange={setMinItems} placeholder="opcional" />
        </Field>
        <Field label="Vale a partir de">
          <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </Field>
        <Field label="Vale até">
          <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        {onlyNew && (
          <Field label="Novidade por (horas)">
            <Input value={newHours} onChange={(e) => setNewHours(e.target.value)} inputMode="numeric" placeholder="48" />
            <span className="text-[11px] text-slate-500">
              {`Vale para produtos que chegaram à loja pela primeira vez há menos de ${newHours.trim() || "48"} ${Number(newHours.trim() || "48") === 1 ? "hora" : "horas"}. Reposição de produto antigo não conta.`}
            </span>
          </Field>
        )}
        <Field label="Limite de usos">
          <Input value={maxUses} onChange={(e) => setMaxUses(e.target.value)} inputMode="numeric" placeholder="sem limite" />
        </Field>
        <Field label="Observação">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="opcional" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm text-slate-300">
        <label className="flex items-center gap-2">
          <Checkbox checked={firstOrderOnly} onChange={(e) => setFirstOrderOnly(e.target.checked)} />
          Só na primeira compra
        </label>
        <label className="flex items-center gap-2">
          <Checkbox checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
          Só novidades
        </label>
        <label className="flex items-center gap-2">
          <Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} />
          Ativo
        </label>
      </div>
      <WriteError>{failed}</WriteError>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          <X className="h-4 w-4" />
          Cancelar
        </Button>
        <Button variant="primary" onClick={submit} disabled={saving || !code.trim()}>
          {saving ? "Salvando…" : initial ? "Salvar cupom" : "Criar cupom"}
        </Button>
      </div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
