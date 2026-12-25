import { Fragment, type ReactNode } from "react";
import { ApiError } from "./errors";
import { brl, spClock } from "./format";

// G332: trocar o nome (ou número, variante, condição) muda o código do produto. O servidor
// confere no PUT e responde 409 com o que está preso ao código velho. Os textos são do
// Designer (review/design.md, "G332 · aviso de troca de nome"); os números vêm do servidor.

export interface RenameOrder {
  id: string;
  number: number;
}

export interface RenameCheck {
  renameCheck: true;
  oldSKU: string;
  newSKU: string;
  blocks: {
    pending?: RenameOrder[];
    paid?: RenameOrder[];
    noStock?: RenameOrder[];
    carts?: number;
    cartsUntil?: string;
  };
  warnings: {
    kits?: number[];
    packParent?: { units: number; child: string };
    packChild?: { parent: string; perUnit: number; units: number };
    priceAction?: { action: number; panel: number };
    slides?: number[];
    popup?: boolean;
    otherLots?: { lots: number; units: number };
  };
}

// renameCheckOf lê a conferência do 409 do PUT. Outro erro (o 409 de texto do G1035, por
// exemplo) devolve null e segue como erro comum.
export function renameCheckOf(err: unknown): RenameCheck | null {
  if (!(err instanceof ApiError) || err.status !== 409) {
    return null;
  }
  const data = err.data as Partial<RenameCheck> | undefined;
  if (!data || data.renameCheck !== true || !data.blocks || !data.warnings) {
    return null;
  }
  return data as RenameCheck;
}

export function renameBlocked(check: RenameCheck): boolean {
  const b = check.blocks;
  return Boolean(b.pending?.length || b.paid?.length || b.noStock?.length || b.carts);
}

const n = (value: number) => <strong>{value}</strong>;
const many = (count: number, one: string, more: string) => (count === 1 ? one : more);

// "2, 5 e 10": cada número em negrito.
function numberList(values: number[]): ReactNode {
  return values.map((v, i) => (
    <Fragment key={i}>
      {i === 0 ? "" : i === values.length - 1 ? " e " : ", "}
      {n(v)}
    </Fragment>
  ));
}

function orderLinks(list: RenameOrder[], onOpenOrder: (id: string) => void): ReactNode {
  return list.map((o, i) => (
    <Fragment key={o.id}>
      {i > 0 && ", "}
      <button type="button" className="font-semibold underline underline-offset-2 hover:text-fg" onClick={() => onOpenOrder(o.id)}>
        #{o.number}
      </button>
    </Fragment>
  ));
}

interface Line {
  short: string;
  text: ReactNode;
}

// warningLines segue a ordem da tabela 2 do Designer. short é o nome curto das listas.
function warningLines(check: RenameCheck): Line[] {
  const w = check.warnings;
  const out: Line[] = [];
  const kits = w.kits ?? [];
  if (kits.length > 0) {
    out.push({
      short: "kit",
      text:
        kits.length === 1 ? (
          <>Kit {n(kits[0])} un sai do site. Refaça no Editar do produto.</>
        ) : (
          <>Kits {numberList(kits)} un saem do site. Refaça no Editar do produto.</>
        ),
    });
  }
  if (w.packParent) {
    out.push({
      short: "vínculo",
      text: (
        <>
          {n(w.packParent.units)} un de {w.packParent.child} que vêm de dentro deste produto saem do site. Refaça o
          vínculo no Editar.
        </>
      ),
    });
  }
  if (w.packChild) {
    out.push({
      short: "vínculo",
      text: (
        <>
          Vem dentro de {w.packChild.parent}, {n(w.packChild.perUnit)} por unidade: {n(w.packChild.units)} un que vêm de
          lá saem do site. Refaça o vínculo no Editar.
        </>
      ),
    });
  }
  if (w.priceAction) {
    out.push({
      short: "preço de ação",
      text: (
        <>
          Preço de ação de <strong>{brl(w.priceAction.action)}</strong> cai: o site volta a{" "}
          <strong>{brl(w.priceAction.panel)}</strong> na hora e só volta com deploy.
        </>
      ),
    });
  }
  const slides = w.slides ?? [];
  if (slides.length > 0 || w.popup) {
    const slideText = slides.length > 0 && (
      <>
        {many(slides.length, "Slide", "Slides")} {numberList(slides)} da capa
      </>
    );
    out.push({
      short: slides.length > 0 && w.popup ? "capa, pop-up" : slides.length > 0 ? "capa" : "pop-up",
      text:
        slides.length > 0 && w.popup ? (
          <>{slideText} e o pop-up somem do site. Escolha o produto de novo em Anúncios.</>
        ) : slides.length > 0 ? (
          <>
            {slideText} {many(slides.length, "some", "somem")} do site. Escolha o produto de novo em Anúncios.
          </>
        ) : (
          <>O pop-up some do site. Escolha o produto de novo em Anúncios.</>
        ),
    });
  }
  const other = w.otherLots;
  if (other && other.lots > 0) {
    out.push({
      short: "outros lotes",
      text: (
        <>
          {n(other.lots)} {many(other.lots, "outro lote", "outros lotes")} em estoque ({n(other.units)} un){" "}
          {many(other.lots, "fica", "ficam")} com o nome velho: o site mostra 2 anúncios. Troque o nome deles também.
        </>
      ),
    });
  }
  return out;
}

// O que ainda precisa ser refeito à mão: preço de ação e outros lotes não entram.
const NOT_REDONE = new Set(["preço de ação", "outros lotes"]);

function shortList(lines: Line[], keep: (short: string) => boolean = () => true): string {
  const names: string[] = [];
  for (const l of lines) {
    for (const name of l.short.split(", ")) {
      if (keep(name) && !names.includes(name)) {
        names.push(name);
      }
    }
  }
  return names.join(", ");
}

export function renameDoneText(check: RenameCheck): string {
  const list = shortList(warningLines(check), (name) => !NOT_REDONE.has(name));
  return list ? `Nome trocado. Falta refazer: ${list}.` : "Nome trocado.";
}

export function renameTitle(check: RenameCheck): string {
  if (renameBlocked(check)) {
    return "Não dá para trocar o nome agora";
  }
  const count = warningLines(check).length;
  return `Trocar o nome solta ${count} ${many(count, "coisa", "coisas")}`;
}

const listClass = "list-disc space-y-1 pl-5";
const closingClass = "pt-1 text-xs text-slate-400";

export function RenameBlockBody({ check, onOpenOrder }: { check: RenameCheck; onOpenOrder: (id: string) => void }) {
  const b = check.blocks;
  const pending = b.pending ?? [];
  const paid = b.paid ?? [];
  const noStock = b.noStock ?? [];
  const carts = b.carts ?? 0;
  const until = b.cartsUntil ? spClock(b.cartsUntil, Date.now()) : "";
  const later = shortList(warningLines(check));
  return (
    <>
      <p>O nome faz parte do código do produto. Com o nome novo, o código muda e quebra o que o cliente já fez:</p>
      <ul className={listClass}>
        {pending.length > 0 && (
          <li>
            {n(pending.length)} {many(pending.length, "pedido", "pedidos")} esperando pagamento (
            {orderLinks(pending, onOpenOrder)}). Espere pagar ou vencer, ou cancele em Pedidos.
          </li>
        )}
        {paid.length > 0 && (
          <li>
            {n(paid.length)} {many(paid.length, "pedido pago", "pedidos pagos")} e em aberto ({orderLinks(paid, onOpenOrder)}).
            Conclua ou cancele em Pedidos.
          </li>
        )}
        {noStock.length > 0 && (
          <li>
            {n(noStock.length)} {many(noStock.length, "pedido pago que não baixou", "pedidos pagos que não baixaram")} o
            estoque ({orderLinks(noStock, onOpenOrder)}). Resolva em Pedidos antes.
          </li>
        )}
        {carts > 0 && (
          <li>
            {n(carts)} {many(carts, "carrinho reservado", "carrinhos reservados")} no site. Espere a reserva vencer ou
            cancele o pedido em Pedidos.{until && <> A última vence às {until}.</>}
          </li>
        )}
      </ul>
      {later && <p>Depois disso, ainda vai pedir confirmação para: {later}.</p>}
      <p className={closingClass}>Nada foi salvo, nem os outros campos.</p>
    </>
  );
}

export function RenameWarnBody({ check }: { check: RenameCheck }) {
  const code = "break-all font-mono text-xs";
  return (
    <>
      <p>
        O código muda de <span className={code}>{check.oldSKU}</span> para <span className={code}>{check.newSKU}</span>.
        Isto continua preso ao código velho:
      </p>
      <ul className={listClass}>
        {warningLines(check).map((l, i) => (
          <li key={i}>{l.text}</li>
        ))}
      </ul>
      <p className={closingClass}>Nada foi salvo ainda.</p>
    </>
  );
}

export interface RenameDialogProps {
  title: string;
  confirm?: string;
  cancel?: string;
  stayFirst?: boolean;
  other?: { label: string; onClick: () => void };
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}

// renameDialogProps monta o ConfirmDialog: bloqueio só fecha ou abre Pedidos; aviso
// pergunta, com o foco e o rosa no Voltar.
export function renameDialogProps(
  check: RenameCheck,
  on: { confirm: () => void; cancel: () => void; openOrders: (id?: string) => void },
): RenameDialogProps {
  if (renameBlocked(check)) {
    return {
      title: renameTitle(check),
      other: { label: "Abrir Pedidos", onClick: () => on.openOrders() },
      onConfirm: on.cancel,
      onCancel: on.cancel,
      children: <RenameBlockBody check={check} onOpenOrder={(id) => on.openOrders(id)} />,
    };
  }
  return {
    title: renameTitle(check),
    confirm: "Trocar mesmo assim",
    cancel: "Voltar",
    stayFirst: true,
    onConfirm: on.confirm,
    onCancel: on.cancel,
    children: <RenameWarnBody check={check} />,
  };
}
