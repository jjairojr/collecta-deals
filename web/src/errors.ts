// Todo erro que o painel mostra passa por aqui: o servidor responde em parte em
// inglês e com detalhe técnico, e a equipe precisa ler o que houve e o que fazer.

export class ApiError extends Error {
  status: number;
  // data é o corpo JSON da resposta, quando veio um: o 409 de item reservado no site traz os pedidos.
  data?: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

const readAgain = "Tente de novo em instantes.";
// Uma gravação sem resposta pode ter entrado: repetir às cegas vende ou lança em dobro.
const checkFirst = "Antes de repetir, atualize a página e veja se a mudança já entrou.";

const next = (write: boolean) => (write ? checkFirst : readAgain);

// O motivo sem o conselho de conferir antes, para quando repetir é seguro.
export function reasonOf(err: unknown): string {
  if (err instanceof ApiError && err.status === 0) {
    return "A conexão caiu.";
  }
  return err instanceof Error ? err.message.replace(checkFirst, "").trim() : "";
}

export function networkError(write: boolean): ApiError {
  return new ApiError(0, `Sem resposta do servidor. Confira a internet. ${next(write)}`);
}

// O servidor devolve a página do painel quando o endereço pedido não existe nele.
export function unreadableError(status: number, html: boolean, write: boolean): ApiError {
  if (html) {
    return new ApiError(status, switchedOff);
  }
  return new ApiError(status, `O servidor respondeu de um jeito inesperado. ${next(write)}`);
}

const switchedOff = "Essa função está desligada neste servidor.";

export function isSwitchedOff(err: unknown): boolean {
  return err instanceof ApiError && err.message === switchedOff;
}

const known: Record<string, string> = {
  "404 page not found": switchedOff,
  "trade not found": "Esse item não existe mais. Atualize a página.",
  "trade already sold": "Esse item já foi vendido. Atualize a página.",
  "trade is not sold": "Esse item não está vendido. Atualize a página.",
  "select at least two holdings to merge": "Escolha pelo menos dois itens para juntar.",
  "cannot merge a sold trade": "Item já vendido não pode ser juntado. Tire ele da seleção.",
  "purchase still has items": "Essa compra ainda tem itens. Desvincule ou exclua os itens antes.",
  "description and a positive amount are required": "Preencha a descrição e um valor maior que zero.",
  "number or name required": "Preencha o número ou o nome do item.",
  "item number or name required": "Preencha o número ou o nome de cada item.",
  "unknown channel or writeOff": "Escolha por onde o item saiu e tente de novo.",
  "shipsFrom must be YYYY-MM-DD": "A data de envio está inválida. Escolha de novo no calendário.",
  "too many photos in one upload": "São fotos demais de uma vez. Envie menos por vez.",
  "photo field required": "Nenhuma foto chegou ao servidor. Escolha a foto de novo.",
  "photo larger than 10 MB": "A foto passa de 10 MB. Envie uma menor.",
  "photo must be jpeg, png or webp": "A foto precisa ser JPG, PNG ou WebP.",
  "url of an uploaded photo required": "Essa foto não foi enviada pelo painel e não dá para apagar por aqui.",
  "no cards selected": "Nenhuma carta escolhida.",
  "telefone inválido": "Telefone inválido. Confira o número com DDD.",
  "image export unavailable": "Gerar imagem está desligado neste servidor.",
};

const statusLabels: Record<string, string> = {
  pending: "Aguardando pagamento",
  paid: "Pago",
  failed: "Pagamento falhou",
  expired: "Expirado",
  cancelled: "Cancelado",
  oversold: "Sem estoque",
  shipped: "Enviado",
  delivered: "Entregue",
  refunded: "Reembolsado",
  vault: "No cofre",
};

const statusWord = new RegExp(`\\b(mudar de|para|pedido como) (${Object.keys(statusLabels).join("|")})\\b`, "g");

// Detalhe de programa, mesmo quando vem depois de um começo em português.
const technical =
  /https?:|json:|invalid character|cannot unmarshal|unexpected end|\bEOF\b|no such file|permission denied|read-only file|no space left|multipart|request body|dial tcp|timeout|deadline|connection re|failed|<\/?[a-z!]/i;

const portuguese =
  /[áâãàéêíóôõúç]|\b(os|da|das|dos|de|para|pelo|pela|sem|nada|nenhum|nenhuma|informe|mensagem|conversa|enquanto|jogo|checkout|desligado|desligada|vazio|vazia|demais|falta|precisa|pode|vem|escolha|envie|use|data|datas|cupom|cupons|pedido|item|itens|estoque|embalagem|falhou)\b/i;

function bodyText(body: string): string {
  const text = body.trim();
  if (!text.startsWith("{")) {
    return text;
  }
  try {
    const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
    for (const field of [parsed.message, parsed.error]) {
      if (typeof field === "string" && field) {
        return field;
      }
    }
    return "";
  } catch {
    return "";
  }
}

function byStatus(status: number, write: boolean): string {
  switch (status) {
    case 403:
      return "O servidor não liberou essa ação.";
    case 404:
      return "Esse registro não existe mais. Atualize a página.";
    case 409:
      return "Esse registro mudou enquanto a tela estava aberta. Atualize a página e tente de novo.";
    case 413:
      return "O arquivo é grande demais. Envie um menor.";
    case 429:
      return "Foram muitas tentativas seguidas. Espere um minuto e tente de novo.";
    case 502:
    case 503:
    case 504:
      return `O servidor está fora do ar ou reiniciando. Espere um minuto. ${next(write)}`;
  }
  if (status >= 500) {
    return `O servidor não conseguiu concluir. ${next(write)} Se continuar, avise quem cuida do painel.`;
  }
  return "O servidor não aceitou os dados. Confira os campos e tente de novo.";
}

// O texto que a pessoa lê, a partir do status e do corpo da resposta de erro.
export function errorMessage(status: number, body: string, write: boolean): string {
  if (status === 401) {
    return "Entre com o token do painel para continuar.";
  }
  const text = bodyText(body);
  if (/^(Arena Collecta desativada|[\w ]+ (store|queue|storage) unavailable$|[\w ]+ not configured$)/.test(text)) {
    return switchedOff;
  }
  if (known[text]) {
    return known[text];
  }
  if (text.startsWith("falha ao mover e ao devolver o item")) {
    return "O item saiu de um jogo e não entrou no outro. Não repita e avise quem cuida do painel.";
  }
  // O estoque andou só em parte: a pessoa precisa saber qual item parou.
  const halfway = /^((?:baixa|abertura)\b[^:]*?\bfalhou[^:]*): (.+)$/s.exec(text);
  if (halfway) {
    return `${halfway[1]}. ${known[halfway[2]] ?? ""} Não repita: confira o pedido e o estoque antes.`.replace("  ", " ");
  }
  const partly = /^(Só parte voltou: .+?)\. Motivo: (.+)\. (Confira o pedido .+)$/s.exec(text);
  if (partly) {
    const reason = known[partly[2]] ?? (technical.test(partly[2]) ? "o servidor não conseguiu gravar" : partly[2]);
    return `${partly[1]}. Motivo: ${reason.replace(/\.$/, "")}. ${partly[3]}`;
  }
  const readable = text.replace(statusWord, (_, before: string, word: string) => `${before} ${statusLabels[word]}`);
  if (portuguese.test(readable) && !technical.test(readable)) {
    return readable;
  }
  return byStatus(status, write);
}
