import type { PackOpened } from "./api";

// Uma abertura de caixa, antes de gravar. units é quantas unidades vêm em cada caixa.
export interface Opening {
  box: string;
  lot: number;
  qty: number;
  content: string;
  units: number;
  // O conteúdo ainda não existe no estoque: a abertura cria o produto.
  fresh: boolean;
}

const count = (n: number) => n.toLocaleString("pt-BR");
const loose = (n: number) => `${count(n)} ${n === 1 ? "unidade solta" : "unidades soltas"}`;

// openingText diz o que sai e o que entra. O servidor faz a mesma conta em internal/trades/open.go.
export function openingText({ box, lot, qty, content, units, fresh }: Opening): string {
  const left = Math.max(lot - qty, 0);
  const closed =
    left === 0
      ? "não sobra nenhuma fechada neste lote"
      : `${left === 1 ? "fica 1 fechada" : `ficam ${count(left)} fechadas`} neste lote`;
  const product = fresh ? `${content}, um produto novo, oculto na vitrine e sem preço` : content;
  return `Abrir ${count(qty)} ${box}: ${closed}, e entram ${loose(qty * units)} de ${product}.`;
}

export interface OpenedNote {
  title: string;
  detail: string;
}

// openedNote conta o que entrou, pelo que o servidor devolveu. Sem resposta dele, a abertura
// já tinha entrado num envio anterior com os mesmos dados.
export function openedNote(opening: Opening, saved: PackOpened | null): OpenedNote {
  const boxes = opening.qty === 1 ? "Caixa aberta" : `${count(opening.qty)} caixas abertas`;
  if (!saved) {
    return {
      title: `${boxes}: +${count(opening.qty * opening.units)} ${opening.content}.`,
      detail: "Já tinha entrado na tentativa anterior.",
    };
  }
  const { child, link } = saved;
  const hidden = !child.listed;
  const unpriced = !((child.askBRL ?? 0) > 0);
  const missing = [hidden && "oculto na vitrine", unpriced && "sem preço"].filter(Boolean).join(" e ");
  return {
    title: `${boxes}: +${count(opening.qty * link.units)} ${child.name}.`,
    detail: missing ? `Ele está ${missing}.` : "",
  };
}
