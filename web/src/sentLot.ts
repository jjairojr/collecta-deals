// O lote de cada quantidade digitada, na hora em que ela foi enviada. Com a resposta perdida a
// lista relida pode já mostrar menos, e repetir ainda é o mesmo envio: recortar pelo que
// sobrou viraria outra venda.
export interface SentLot {
  text: string;
  lot: number;
}

export function noteSent(sent: SentLot[], text: string, lot: number): SentLot[] {
  return sent.some((s) => s.text === text) ? sent : [...sent, { text, lot }];
}

// lotFor é o lote de que a quantidade digitada sai. Na dúvida, o do envio dela: só assim
// repetir é o mesmo envio. Depois de uma recusa ele ainda conta, para lotShort perceber.
export function lotFor(sent: SentLot[], text: string, now: number, inDoubt: boolean): number {
  const then = sent.find((s) => s.text === text)?.lot ?? now;
  return inDoubt ? then : Math.max(then, now);
}

// lotChange é a frase de quando o lote mudou depois do envio.
export function lotChange(sent: SentLot[], text: string, now: number): string | null {
  const last = sent.find((s) => s.text === text) ?? sent[sent.length - 1];
  return last && last.lot !== now ? `Antes do envio havia ${last.lot} no lote; agora há ${now}.` : null;
}

// lotShort: o servidor já respondeu que aquele envio não entrou, e o lote não tem mais o que
// ele pedia. Mandar de novo venderia menos do que a pessoa digitou; ela escolhe outra quantidade.
export function lotShort(units: number | null, now: number, inDoubt: boolean): boolean {
  return !inDoubt && units !== null && units > now;
}
