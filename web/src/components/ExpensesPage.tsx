import { useEffect, useId, useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Coins,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  createExpense,
  deleteExpense,
  listExpenses,
  updateExpense,
  type Expense,
} from "../api";
import { brl2, dayLabel } from "../format";
import { moneyOf, moneyText, readMoney } from "../money";
import { StaleContext, useListReader, useStale } from "../staleList";
import DoneNotice from "./DoneNotice";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import StaleNotice, { StaleRow } from "./StaleNotice";
import WriteError from "./WriteError";
import { useFormWrite, useWrite, type Look } from "../useWrite";
import { Kpi, missingOf } from "./ui/kpi";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { EnterForm, Missing } from "./ui/enter-form";
import { Input } from "./ui/input";
import { MoneyInput, moneyRow } from "./ui/money-input";
import { ToggleGroup } from "./ui/toggle-group";
import { plural } from "../orderReturn";

const CATEGORY_SUGGESTIONS = [
  "Frete",
  "Embalagem",
  "Taxas",
  "Anúncios",
  "Material",
  "Aluguel",
  "Assinatura",
  "Outros",
];

// Months are compared as "YYYY-MM" strings; monthIndex turns one into a
// linear count so recurring spans (start → end) can be measured in months.
function monthOf(date: string): string {
  return date.slice(0, 7);
}

function monthIndex(month: string): number {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return y * 12 + (m - 1);
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function shiftMonth(month: string, by: number): string {
  const idx = monthIndex(month) + by;
  const y = Math.floor(idx / 12);
  const m = idx - y * 12 + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

function lastDayOfMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const last = new Date(y, m, 0).getDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

function monthLabel(month: string): string {
  const label = new Date(`${month}-01T12:00:00`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

type ExpenseSpan = Pick<Expense, "date" | "endDate" | "recurring">;

function activeInMonth(e: ExpenseSpan, month: string): boolean {
  if (!e.recurring) {
    return monthOf(e.date) === month;
  }
  if (monthOf(e.date) > month) {
    return false;
  }
  return !e.endDate || month <= monthOf(e.endDate);
}

// Acima deste valor, o primeiro toque em Adicionar só pede a confirmação do valor lido:
// quem digita os centavos juntos ("4890" pensando em R$ 48,90) vê o erro antes de gravar.
export const HIGH_EXPENSE_BRL = 1000;

// expenseAsk diz se o valor do formulário pede confirmação antes de gravar. Um valor
// que já estava salvo (editar o aluguel de sempre) não pede de novo.
export function expenseAsk(text: string, saved?: number): number | null {
  const r = readMoney(text);
  if (r.kind !== "ok" || r.value <= HIGH_EXPENSE_BRL || r.value === saved) {
    return null;
  }
  return r.value;
}

// Quanto tempo a linha verde da despesa salva fica na tela.
export const EXPENSE_SAVED_MS = 8_000;

// SentExpense é o que o formulário gravou, para a tela dizer onde a despesa ficou.
export type SentExpense = ExpenseSpan & { description: string; amountBRL: number };

// expenseMonthNote avisa embaixo da data quando a despesa não aparece no mês da tela.
export function expenseMonthNote(e: ExpenseSpan, month: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || activeInMonth(e, month)) {
    return null;
  }
  const own = monthLabel(monthOf(e.date)).toLowerCase();
  return e.recurring && monthOf(e.date) > month ? `Começa em ${own}.` : `Fica em ${own}.`;
}

// expenseLanding diz para que mês a tela vai depois de adicionar: o da despesa, quando
// o mês aberto não a mostra, para ela não sumir e ser lançada de novo.
export function expenseLanding(e: ExpenseSpan, month: string): string {
  return activeInMonth(e, month) ? month : monthOf(e.date);
}

// expenseSavedNote é a linha verde depois de adicionar: o dia, o que, quanto e o mês na tela.
export function expenseSavedNote(e: SentExpense, shown: string): string {
  return `Despesa salva em ${dayLabel(e.date)}: ${e.description}, ${brl2(e.amountBRL)}. Você está vendo ${monthLabel(shown).toLowerCase()}.`;
}

// expenseLook diz em que mês conferir a despesa enviada quando o mês da tela não a mostra.
export function expenseLook(e: ExpenseSpan, month: string, go?: (month: string) => void): Look | null {
  const own = monthOf(e.date);
  if (own === month || activeInMonth(e, month)) {
    return null;
  }
  const label = monthLabel(own).toLowerCase();
  const name = own.slice(0, 4) === month.slice(0, 4) ? label.split(" ")[0] : label;
  return { text: `Confira também em ${name}.`, go: go && (() => go(own)) };
}

// monthsActive counts how many months a recurring expense has charged, from its
// start month through min(end month, the month being totalled).
function monthsActive(e: Expense, upTo: string): number {
  let end = upTo;
  if (e.endDate && monthOf(e.endDate) < end) {
    end = monthOf(e.endDate);
  }
  const span = monthIndex(end) - monthIndex(monthOf(e.date)) + 1;
  return Math.max(span, 0);
}

function allTimeTotal(expenses: Expense[]): number {
  const now = currentMonth();
  let total = 0;
  for (const e of expenses) {
    if (e.recurring) {
      total += e.amountBRL * monthsActive(e, now);
    } else {
      total += e.amountBRL;
    }
  }
  return total;
}

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { error, stale, load, saved } = useListReader(
    listExpenses,
    (r) => {
      setExpenses(r.expenses);
      setLoaded(true);
    },
    "Tente de novo em instantes.",
  );
  const [month, setMonth] = useState(currentMonth);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    if (added) {
      const id = window.setTimeout(() => setAdded(null), EXPENSE_SAVED_MS);
      return () => window.clearTimeout(id);
    }
  }, [added]);

  useEffect(() => {
    load();
  }, [load]);

  const fixed = useMemo(
    () => expenses.filter((e) => e.recurring && activeInMonth(e, month)),
    [expenses, month],
  );
  const oneOffs = useMemo(
    () => expenses.filter((e) => !e.recurring && activeInMonth(e, month)),
    [expenses, month],
  );
  const fixedTotal = useMemo(
    () => fixed.reduce((s, e) => s + e.amountBRL, 0),
    [fixed],
  );
  const oneOffTotal = useMemo(
    () => oneOffs.reduce((s, e) => s + e.amountBRL, 0),
    [oneOffs],
  );
  const allTime = useMemo(() => allTimeTotal(expenses), [expenses]);
  const missing = missingOf(loaded, error !== null);

  return (
    <StaleContext.Provider value={stale}>
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            className="rounded-[8px] border-2 border-outline bg-panel p-1.5 text-slate-400 hover:bg-raised hover:text-slate-200"
            title="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[170px] text-center font-display text-base font-extrabold text-fg">
            {monthLabel(month)}
          </span>
          <button
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            className="rounded-[8px] border-2 border-outline bg-panel p-1.5 text-slate-400 hover:bg-raised hover:text-slate-200"
            title="Próximo mês"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {month !== currentMonth() && (
            <button
              onClick={() => setMonth(currentMonth())}
              className="ml-2 text-xs font-medium text-sky-300 hover:text-sky-200"
            >
              Hoje
            </button>
          )}
        </div>
        <Button onClick={() => setAdding((a) => !a)} whileStale={adding}>
          <Plus /> {adding ? "Fechar" : "Nova despesa"}
        </Button>
      </div>

      {added && (
        <DoneNotice className="sticky top-20 z-20 bg-panel">{added}</DoneNotice>
      )}

      <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
        <Kpi
          icon={<Wallet className="h-5 w-5" />}
          label="Total do mês"
          value={brl2(fixedTotal + oneOffTotal)}
          missing={missing}
          sub={monthLabel(month)}
        />
        <Kpi
          icon={<RefreshCw className="h-5 w-5" />}
          label="Fixas"
          value={brl2(fixedTotal)}
          missing={missing}
          sub={`${fixed.length} por mês`}
        />
        <Kpi
          icon={<Receipt className="h-5 w-5" />}
          label="Variáveis"
          value={brl2(oneOffTotal)}
          missing={missing}
          sub={plural(oneOffs.length, "lançamento", "lançamentos")}
        />
        <Kpi
          icon={<Coins className="h-5 w-5" />}
          label="Total all time"
          value={brl2(allTime)}
          missing={missing}
          sub={plural(expenses.length, "despesa cadastrada", "despesas cadastradas")}
        />
      </div>

      {error && <LoadError onRetry={load}>{`Não carregou as despesas. ${error}`}</LoadError>}

      {adding && (
        <AddExpenseForm
          month={month}
          onAdded={(sent) => {
            setAdding(false);
            const shown = expenseLanding(sent, month);
            setMonth(shown);
            setAdded(expenseSavedNote(sent, shown));
            void saved("new");
          }}
          reread={() => saved("new", true)}
          lookFor={(sent) => expenseLook(sent, month, setMonth)}
        />
      )}
      <StaleNotice at="new" />

      {missing ? (
        missing === "loading" && <EmptyState>Carregando despesas…</EmptyState>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="font-display text-base font-extrabold text-fg">
              Fixas do mês{" "}
              <span className="font-normal text-slate-500">
                · {fixed.length}
              </span>
            </h2>
            {fixed.length === 0 ? (
              <EmptyState>
                Nenhuma despesa fixa ativa em {monthLabel(month)}.
              </EmptyState>
            ) : (
              <ExpenseTable
                expenses={fixed}
                month={month}
                recurring
                onChanged={saved}
              />
            )}
          </section>
          <section className="space-y-3">
            <h2 className="font-display text-base font-extrabold text-fg">
              Lançamentos do mês{" "}
              <span className="font-normal text-slate-500">
                · {oneOffs.length}
              </span>
            </h2>
            {oneOffs.length === 0 ? (
              <EmptyState>
                Nenhum lançamento em {monthLabel(month)}. Clique em “Nova
                despesa” para registrar.
              </EmptyState>
            ) : (
              <ExpenseTable expenses={oneOffs} month={month} onChanged={saved} />
            )}
          </section>
        </div>
      )}
    </div>
    </StaleContext.Provider>
  );
}

function ExpenseTable({
  expenses,
  month,
  recurring,
  onChanged,
}: {
  expenses: Expense[];
  month: string;
  recurring?: boolean;
  onChanged: (at: string, unsure?: boolean) => Promise<void>;
}) {
  return (
    <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="font-pixel border-b-2 border-outline bg-raised text-left text-[8px] uppercase text-brand-label">
            <th className="px-3 py-2 font-bold">Despesa</th>
            <th className="px-3 py-2 font-bold">{recurring ? "Desde" : "Data"}</th>
            <th className="px-3 py-2 text-right font-bold">
              {recurring ? "Valor / mês" : "Valor"}
            </th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {expenses.map((e) => (
            <ExpenseRow
              key={e.id}
              e={e}
              month={month}
              onChanged={(unsure) => onChanged(e.id, unsure)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExpenseRow({
  e,
  month,
  onChanged,
}: {
  e: Expense;
  month: string;
  onChanged: (unsure?: boolean) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const { busy, failed, write } = useWrite();
  const stale = useStale();

  const run = (work: () => Promise<unknown>) =>
    write(async () => {
      await work();
      await onChanged();
    });

  const endRecurring = () => {
    if (confirm(`Encerrar "${e.description}" em ${monthLabel(month)}?`)) {
      run(() => updateExpense(e.id, { ...e, endDate: lastDayOfMonth(month) }));
    }
  };

  const remove = () => {
    if (confirm(`Apagar a despesa "${e.description}"?`)) {
      run(() => deleteExpense(e.id));
    }
  };

  return (
    <>
      <tr className="border-b-2 border-outline/15 last:border-0 hover:bg-raised/70">
        <td className="px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-brand text-white">
              {e.recurring ? (
                <CalendarClock className="h-4 w-4" />
              ) : (
                <Receipt className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-100" title={e.description}>
                {e.description}
              </div>
              <div className="truncate text-[10px] text-slate-500">
                {[e.category, e.store, e.notes].filter(Boolean).join(" · ")}
                {e.recurring && e.endDate
                  ? `${e.category || e.store || e.notes ? " · " : ""}até ${monthLabel(monthOf(e.endDate))}`
                  : ""}
              </div>
            </div>
          </div>
        </td>
        <td className="px-3 py-2 tabular-nums text-slate-400">
          {e.recurring ? monthLabel(monthOf(e.date)) : dayLabel(e.date)}
        </td>
        <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-200">
          {brl2(e.amountBRL)}
        </td>
        <td className="px-3 py-2">
          <div className="flex items-center justify-end gap-1">
            {e.recurring && !e.endDate && (
              <button
                onClick={endRecurring}
                disabled={busy || stale}
                className="rounded-[8px] border-2 border-outline bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                title="Parar de contar esta despesa a partir do mês seguinte"
              >
                Encerrar
              </button>
            )}
            <button
              onClick={() => setEditing((v) => !v)}
              disabled={stale}
              className="flex items-center gap-1 rounded-[8px] border-2 border-outline bg-panel px-2 py-1 text-xs font-bold text-slate-200 hover:bg-raised disabled:opacity-50"
            >
              <Pencil className="h-3 w-3" /> Editar
            </button>
            <button
              onClick={remove}
              disabled={busy || stale}
              className="rounded-[8px] border-2 border-outline bg-panel p-1.5 text-slate-400 hover:bg-rose-950/40 hover:text-rose-300 disabled:opacity-50"
              title="Apagar"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <WriteError className="ml-auto mt-1 max-w-[260px] text-right">{failed}</WriteError>
        </td>
      </tr>
      {editing && (
        <tr className="bg-slate-900/60">
          <td colSpan={4} className="px-3 py-3">
            <ExpenseForm
              initial={e}
              month={month}
              onDone={() => {
                setEditing(false);
                onChanged();
              }}
              reread={() => onChanged(true)}
            />
          </td>
        </tr>
      )}
      <StaleRow at={e.id} colSpan={4} />
    </>
  );
}

function AddExpenseForm({
  month,
  onAdded,
  reread,
  lookFor,
}: {
  month: string;
  onAdded: (sent: SentExpense) => void;
  reread: () => Promise<void>;
  lookFor: (sent: ExpenseSpan) => Look | null;
}) {
  const defaultDate =
    month === currentMonth()
      ? new Date().toISOString().slice(0, 10)
      : `${month}-01`;
  return (
    <Card className="p-4">
      <ExpenseForm
        initial={{ date: defaultDate }}
        month={month}
        onDone={onAdded}
        reread={reread}
        lookFor={lookFor}
      />
    </Card>
  );
}

// ExpenseForm handles both create (initial without id) and edit (initial is a
// full Expense) so row editing and the add card share one set of fields.
function ExpenseForm({
  initial,
  month,
  onDone,
  reread,
  lookFor,
}: {
  initial: Partial<Expense>;
  month: string;
  onDone: (sent: SentExpense) => void;
  reread: () => Promise<void>;
  lookFor?: (sent: ExpenseSpan) => Look | null;
}) {
  const listId = useId();
  const [recurring, setRecurring] = useState(Boolean(initial.recurring));
  const [date, setDate] = useState(initial.date ?? "");
  const [endDate, setEndDate] = useState(initial.endDate ?? "");
  const [description, setDescription] = useState(initial.description ?? "");
  const [category, setCategory] = useState(initial.category ?? "");
  const [amount, setAmount] = useState(
    initial.amountBRL ? moneyText(initial.amountBRL) : "",
  );
  const [store, setStore] = useState(initial.store ?? "");
  const [notes, setNotes] = useState(initial.notes ?? "");
  const { busy: saving, failed, write, looks, release } = useFormWrite(reread, lookFor);
  // Texto do valor já confirmado: mudar o valor desfaz a confirmação.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const ask = expenseAsk(amount, initial.amountBRL);
  const asking = ask !== null && confirmed === amount;

  const elsewhere = expenseMonthNote({ date, recurring, endDate: recurring ? endDate : "" }, month);

  const read = readMoney(amount);
  const missing =
    date === "" ? "data" : description.trim() === "" ? "descrição" : read.kind === "ok" && read.value > 0 ? null : "valor";

  const submit = async () => {
    if (ask !== null && confirmed !== amount) {
      setConfirmed(amount);
      return;
    }
    const id = initial.id;
    const span = { date, recurring, endDate: recurring ? endDate : "" };
    const saved = await write(async (code) => {
      const body = {
        ...span,
        description: description.trim(),
        category: category.trim(),
        amountBRL: moneyOf("Valor", amount, initial.amountBRL),
        store: store.trim(),
        notes: notes.trim(),
      };
      await (id ? updateExpense(id, body) : createExpense(body, code));
    }, span);
    if (saved) {
      onDone({ ...span, description: description.trim(), amountBRL: moneyOf("Valor", amount, initial.amountBRL) });
    }
  };

  return (
    <EnterForm onSubmit={submit} className={`flex flex-wrap gap-2 ${moneyRow}`}>
      <Field label="Tipo">
        <ToggleGroup
          value={recurring ? "fixed" : "single"}
          onChange={(v) => setRecurring(v === "fixed")}
          options={[
            { value: "single", label: "Única" },
            { value: "fixed", label: "Fixa mensal" },
          ]}
        />
      </Field>
      <Field label={recurring ? "Desde" : "Data"}>
        <Input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-40"
        />
        {elsewhere && (
          <span role="status" className="money-note block w-40 text-[11px] normal-case tracking-normal text-amber-300">
            {elsewhere}
          </span>
        )}
      </Field>
      {recurring && (
        <Field label="Até (opcional)">
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-40"
          />
        </Field>
      )}
      <Field label="Descrição">
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={recurring ? "Aluguel da loja" : "Envelopes e bubble wrap"}
          className="w-56"
        />
      </Field>
      <Field label="Categoria">
        <Input
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          list={listId}
          placeholder="Frete"
          className="w-36"
        />
        <datalist id={listId}>
          {CATEGORY_SUGGESTIONS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label={recurring ? "Valor R$ / mês" : "Valor R$"}>
        <MoneyInput
          value={amount}
          onChange={setAmount}
          placeholder="0,00"
          className="w-32"
        />
      </Field>
      <Field label="Loja / fornecedor">
        <Input
          value={store}
          onChange={(e) => setStore(e.target.value)}
          placeholder="Correios"
          className="w-40"
        />
      </Field>
      <Field label="Notas">
        <Input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-48"
        />
      </Field>
      <Button type="submit" variant={asking ? "warn" : undefined} disabled={missing !== null || saving}>
        {saving ? "Salvando…" : asking ? `Confirmar ${brl2(ask)}` : initial.id ? "Salvar" : "Adicionar"}
      </Button>
      <WriteError className="w-full" looks={looks} onRelease={release}>
        {failed}
      </WriteError>
      {!saving && <Missing className="w-full">{missing}</Missing>}
    </EnterForm>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </span>
      {children}
    </label>
  );
}
