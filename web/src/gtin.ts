// G1013: leitor do código de barras (GTIN) digitado no cadastro de selado e acessório.
// Aceita EAN-13, UPC-12 e EAN-8, com espaço, hífen ou ponto entre os números.
// GTIN-14 (caixa de atacado) não entra. Só confere: nada aqui obriga a preencher,
// e o vazio é um estado válido. O servidor lê igual (internal/trades/gtin.go).
export type GtinFormat = "EAN-13" | "UPC-12" | "EAN-8";

export type GtinReading =
  | { kind: "empty" }
  // ok: 8, 12 ou 13 números e o último confere. internal: começa com 2, código de loja.
  | { kind: "ok"; value: string; format: GtinFormat; internal: boolean }
  // short: 1 a 7 ou 9 a 11 números, o caminho normal enquanto digita.
  | { kind: "short"; digits: number }
  // long: 14 números ou mais.
  | { kind: "long"; digits: number }
  // letter: sobrou algo que não é número; letter é o primeiro achado.
  | { kind: "letter"; letter: string }
  // wrong: 8, 12 ou 13 números e o último não bate com a conta dos outros.
  | { kind: "wrong"; value: string; format: GtinFormat };

const FORMATS: Record<number, GtinFormat> = { 8: "EAN-8", 12: "UPC-12", 13: "EAN-13" };

// Dígito verificador GS1: da direita para a esquerda, pesos 3, 1, 3, 1…
// sobre os números sem o último. O dígito é o que falta para a próxima dezena.
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export function readGtin(text: string | undefined): GtinReading {
  const t = (text ?? "").replace(/[\s.\-]/g, "");
  if (t === "") {
    return { kind: "empty" };
  }
  const letter = [...t].find((c) => c < "0" || c > "9");
  if (letter !== undefined) {
    return { kind: "letter", letter };
  }
  if (t.length >= 14) {
    return { kind: "long", digits: t.length };
  }
  const format = FORMATS[t.length];
  if (!format) {
    return { kind: "short", digits: t.length };
  }
  if (gtinCheckDigit(t.slice(0, -1)) !== Number(t[t.length - 1])) {
    return { kind: "wrong", value: t, format };
  }
  return { kind: "ok", value: t, format, internal: t[0] === "2" };
}

// O lote tem um código que confere? Vazio e "não confere" contam como sem código.
export function hasGtin(text: string | undefined): boolean {
  return readGtin(text).kind === "ok";
}

// O que o formulário manda ao servidor: os números de um código que confere, vazio
// para apagar, e o texto como veio quando não confere (o servidor recusa e o antigo fica).
export function gtinToSend(text: string | undefined): string {
  const r = readGtin(text);
  if (r.kind === "ok") {
    return r.value;
  }
  return r.kind === "empty" ? "" : (text ?? "").trim();
}

export type GtinTone = "amber" | "slate" | "rose" | "emerald";

export type GtinLine = {
  text: string;
  tone: GtinTone;
  // alert: linha vermelha, role="alert", borda vermelha no campo.
  alert: boolean;
  // invalid: aria-invalid no campo, em todo erro certo: não confere, letra e 14
  // números ou mais (G1039).
  invalid: boolean;
};

// G1026: com o campo em foco, 8 e 12 números ainda podem ser o meio de um EAN-13.
// Esses dois tamanhos ficam sem veredito até o 13º número ou até sair do campo.
// Depois de um salvar recusado (notSaved), o veredito vale já, como na #495.
function midway(r: GtinReading, opts: { typing?: boolean; notSaved?: boolean }): boolean {
  return !!opts.typing && !opts.notSaved && (r.kind === "wrong" || r.kind === "ok") && r.format !== "EAN-13";
}

// A linha embaixo do campo, com o texto exato do Designer. Nunca mostra o dígito
// "certo": só a caixa tem o número. notSaved: depois de salvar um código que o
// servidor recusou, a linha de erro ganha " Não foi gravado.". typing: o campo
// está em foco (G1026).
export function gtinLine(
  r: GtinReading,
  opts: { accessory?: boolean; notSaved?: boolean; typing?: boolean } = {},
): GtinLine {
  const tail = opts.notSaved ? " Não foi gravado." : "";
  if (r.kind === "wrong" && midway(r, opts)) {
    return gtinLine({ kind: "short", digits: r.value.length }, opts);
  }
  switch (r.kind) {
    case "empty":
      return {
        text: "Sem código de barras: o Google não compara o preço. Os números ficam embaixo das barras, na caixa.",
        tone: opts.accessory ? "slate" : "amber",
        alert: false,
        invalid: false,
      };
    case "short":
      return {
        text: `${r.digits} ${r.digits === 1 ? "número" : "números"}. O código tem 8, 12 ou 13.${tail}`,
        tone: "slate",
        alert: false,
        invalid: false,
      };
    case "long":
      return {
        text: `${r.digits} números. O código tem 8, 12 ou 13: confira na caixa.${tail}`,
        tone: "rose",
        alert: true,
        invalid: true,
      };
    case "letter":
      return { text: `Só números. Tire a letra “${r.letter}”.${tail}`, tone: "rose", alert: true, invalid: true };
    case "wrong":
      return {
        text: `Este código não confere. Algum número foi trocado: confira na caixa.${tail}`,
        tone: "rose",
        alert: true,
        invalid: true,
      };
    case "ok":
      return r.internal
        ? {
            text: `✓ ${r.format} conferido. Começa com 2: é código interno de loja, não vai para o Google.`,
            tone: "amber",
            alert: false,
            invalid: false,
          }
        : { text: `✓ ${r.format} conferido`, tone: "emerald", alert: false, invalid: false };
  }
}

// G1026: o leitor de tela só anuncia o "conferido" que já é o veredito. Um EAN-8 ou
// UPC-12 que confere com o campo em foco fica verde, mas calado, porque pode ser o
// meio de um EAN-13.
export function gtinLive(r: GtinReading, typing?: boolean): "polite" | undefined {
  return r.kind === "ok" && !midway(r, { typing }) ? "polite" : undefined;
}

// G1039: o que o leitor de tela ouve. O campo tem duas regiões fixas, que existem
// desde o início e vazias: uma educada, para o "conferido", e uma de alerta, para
// o erro. A linha que se vê não anuncia nada. Uma região só muda quando o veredito
// muda, então nada nasce junto com o texto e nada se repete.
export type GtinSpeech = { polite: string; alert: string };
export type GtinVoice = { said: GtinSpeech; heard: GtinSpeech };

// O veredito de cada região agora. polite null: EAN-8 ou UPC-12 que confere, em
// foco, que ainda pode ser o meio de um EAN-13. Ele espera a saída do campo.
export function gtinVerdict(r: GtinReading, line: GtinLine, typing?: boolean): { polite: string | null; alert: string } {
  return {
    polite: gtinLive(r, typing) === "polite" ? line.text : r.kind === "ok" ? null : "",
    alert: line.alert ? line.text : "",
  };
}

// Ao abrir o campo, o veredito do valor que já veio conta como ouvido: abrir o
// Editar de um item com código não anuncia nada.
export function gtinVoiceStart(v: { polite: string | null; alert: string }): GtinVoice {
  return { said: { polite: "", alert: "" }, heard: { polite: v.polite ?? "", alert: v.alert } };
}

// O passo seguinte. Devolve o mesmo objeto quando nada muda, para o React não
// redesenhar. O EAN-8 ou UPC-12 em foco limpa a região sem anunciar, e o veredito
// novo é anunciado na saída do campo. Sair sem mudar o valor não repete.
export function gtinSpeak(v: GtinVoice, now: { polite: string | null; alert: string }): GtinVoice {
  const said = { ...v.said };
  const heard = { ...v.heard };
  if (now.polite === null) {
    said.polite = "";
  } else if (now.polite !== heard.polite) {
    said.polite = now.polite;
    heard.polite = now.polite;
  }
  if (now.alert !== heard.alert) {
    said.alert = now.alert;
    heard.alert = now.alert;
  }
  const same =
    said.polite === v.said.polite &&
    said.alert === v.said.alert &&
    heard.polite === v.heard.polite &&
    heard.alert === v.heard.alert;
  return same ? v : { said, heard };
}
