import { ApiError, isSwitchedOff, reasonOf } from "./errors";
import { codeMaker, writeAttemptHeader, writeCodeHeader } from "./writeCode";

// As frases do servidor para um código que ele já conhece (internal/api/write_guard.go).
export const WRITE_ENTERED = "Esta gravação já entrou. Atualize a lista.";
export const WRITE_UNKNOWN = "Não dá para saber se entrou. Atualize a página e confira a lista.";
// O servidor só diz isto antes de gravar, e só de um código que não gravou nada antes.
export const WRITE_NOT_SAVED =
  "Não salvou, e nada foi gravado. Pode tocar de novo. Se falhar outra vez, anote a venda no papel (item, quantidade e preço) e lance depois.";

// lost: sem resposta. unknown: o servidor não sabe se entrou. changed: os dados mudaram
// depois de uma dessas duas. repeated: igual a uma delas, feita num formulário já fechado.
// expired: o servidor já pode ter esquecido o código, e repetir gravaria de novo.
export type DoubtKind = "lost" | "unknown" | "changed" | "repeated" | "expired";

// O servidor esquece o código em 24 horas (writeKeep). A hora a menos é folga.
export const CODE_LIFE_MS = 23 * 60 * 60 * 1000;

// Doubt é a falha em que a gravação pode ter entrado. A mensagem só diz o que houve; o que
// fazer (doubtAdvice) depende de a lista ter sido lida de novo.
export class Doubt extends Error {
  kind: DoubtKind;

  constructor(kind: DoubtKind, message: string) {
    super(message);
    this.name = "Doubt";
    this.kind = kind;
  }
}

// O conselho fala da lista que está na tela: só vale depois de ela ser lida de novo.
export const doubtAdvice: Record<DoubtKind, string> = {
  lost: "Toque no botão de novo: se já tiver entrado, não grava outra vez.",
  unknown: "A lista acabou de ser atualizada: confira se entrou.",
  changed: "A lista acabou de ser atualizada: confira. Para gravar estes dados mesmo assim, toque de novo.",
  repeated: "A lista acabou de ser atualizada: confira. Se não entrou, ou se esta é outra, toque de novo.",
  expired: "A lista acabou de ser atualizada: confira se entrou.",
};

// O aviso que ficou na tela até o prazo passar: nem o código nem a lista dele valem mais.
export const agedAdvice = "Isso já tem quase um dia ou mais: toque no botão para atualizar a lista e confira antes de gravar.";

type Answer = "refused" | "lost" | "unknown";

// Recusa que vem antes de o servidor olhar o código: não diz nada do envio anterior.
const SAYS_NOTHING = [401, 403, 413, 429];

function answerOf(err: unknown, before: Answer): Answer {
  if (!(err instanceof ApiError)) {
    return "lost";
  }
  if (err.message === WRITE_NOT_SAVED) {
    return "refused";
  }
  if (err.message === WRITE_UNKNOWN || err.status === 500) {
    return "unknown";
  }
  if (SAYS_NOTHING.includes(err.status)) {
    return before;
  }
  return isSwitchedOff(err) || (err.status >= 400 && err.status < 500 && err.status !== 408) ? "refused" : "lost";
}

interface Try {
  content: string;
  code: string;
  // Quando o código saiu pela primeira vez.
  at: number;
  attempt: number;
  answer: Answer;
  // O formulário que enviou. null: ele já seguiu para outra gravação.
  form: object | null;
}

export interface FormCode {
  send<T>(content: string, post: (headers?: Record<string, string>) => Promise<T>): Promise<T | null>;
  // Os envios que podem ter entrado: os deste formulário e, com content, os iguais a ele.
  unsure(content?: string): string[];
  // O aviso destes dados passou do prazo, e a lista não foi lida de novo depois disso.
  aged(content: string): boolean;
  release(): void;
}

// Os envios sem resposta certa de todos os formulários, até a página ser recarregada:
// fechar o formulário e lançar igual de novo também precisa do aviso.
const pageTries: Try[] = [];

// formCode é o código das gravações de um formulário aberto. Enquanto os dados forem os
// mesmos, tentar de novo leva o mesmo código e o servidor grava uma vez só. Depois do
// sucesso, ou num formulário novo, o código é outro: dois lançamentos iguais entram.
export function formCode(
  newId: (() => string) | undefined = codeMaker(),
  tries: Try[] = pageTries,
  // Relógio de parede: conta também o tempo em que o computador dormiu.
  now: () => number = Date.now,
): FormCode {
  const form = {};
  let warned: { content: string; at: number } | null = null;

  const old = (at: number) => Math.abs(now() - at) >= CODE_LIFE_MS;
  const warnedOf = (content: string) => warned?.content === content && !old(warned.at);
  const own = (content: string) => tries.find((t) => t.form === form && t.content === content);

  const drop = (gone: (t: Try) => boolean) => {
    for (let i = tries.length - 1; i >= 0; i -= 1) {
      if (gone(tries[i])) {
        tries.splice(i, 1);
      }
    }
  };
  const entered = (sent: Try) => {
    drop((t) => t === sent || (t.form === form && t.answer === "refused"));
    for (const t of tries) {
      if (t.form === form) {
        t.form = null;
      }
    }
  };
  const open = () => tries.filter((t) => t.answer !== "refused");
  // O que a pessoa precisa conferir antes de mandar estes dados com um código novo.
  const pending = (content: string): Doubt | null => {
    if (open().some((t) => t.form === form)) {
      return new Doubt("changed", "A gravação anterior ficou sem resposta e pode ter entrado.");
    }
    if (open().some((t) => t.content === content)) {
      return new Doubt("repeated", "Uma gravação igual a esta ficou sem resposta e pode ter entrado.");
    }
    return null;
  };

  return {
    // Responde null quando o servidor diz que entrou, mas já não tem a resposta.
    async send(content, post) {
      if (!newId) {
        return post();
      }
      let sent = own(content);
      // Também depois de uma recusa: ela pode ter vindo com uma parte gravada.
      if (sent && old(sent.at)) {
        warned = { content, at: now() };
        throw new Doubt("expired", "O envio anterior tem quase um dia ou mais, e o servidor pode não lembrar mais dele.");
      }
      if (!sent) {
        const doubt = warnedOf(content) ? null : pending(content);
        if (doubt) {
          warned = { content, at: now() };
          throw doubt;
        }
        drop((t) => (t.form === form ? t.answer === "refused" : t.content === content));
        sent = { content, code: newId(), at: now(), attempt: 0, answer: "refused", form };
        tries.push(sent);
      }
      warned = null;
      sent.attempt += 1;
      const before = sent.answer;
      // Sem resposta até prova em contrário: a tela pode fechar no meio.
      sent.answer = before === "unknown" ? before : "lost";
      try {
        const reply = await post({ [writeCodeHeader]: sent.code, [writeAttemptHeader]: String(sent.attempt) });
        entered(sent);
        return reply;
      } catch (err: unknown) {
        if (err instanceof ApiError && err.message === WRITE_ENTERED) {
          entered(sent);
          return null;
        }
        sent.answer = answerOf(err, before);
        if (err instanceof ApiError && SAYS_NOTHING.includes(err.status)) {
          throw err;
        }
        if (sent.answer === "lost") {
          throw new Doubt("lost", reasonOf(err));
        }
        if (sent.answer === "unknown") {
          const reason = err instanceof ApiError && err.status === 500 ? `${reasonOf(err)} ` : "";
          throw new Doubt("unknown", `${reason}Não dá para saber se entrou.`);
        }
        throw err;
      }
    },

    unsure: (content) => [
      ...new Set(open().filter((t) => t.form === form || t.content === content).map((t) => t.content)),
    ],

    aged: (content) => {
      if (warnedOf(content)) {
        return false;
      }
      const sent = own(content);
      return sent ? old(sent.at) : warned?.content === content;
    },

    // A pessoa conferiu a lista e não entrou: o próximo toque leva outro código.
    release: () => {
      drop((t) => t.form === form);
      warned = null;
    },
  };
}
