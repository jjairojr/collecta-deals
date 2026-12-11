import { ApiError, isSwitchedOff, reasonOf } from "./errors";
import { codeMaker, writeAttemptHeader, writeCodeHeader } from "./writeCode";

// As frases do servidor para um código que ele já conhece (internal/api/write_guard.go).
export const WRITE_ENTERED = "Esta gravação já entrou. Atualize a lista.";
export const WRITE_UNKNOWN = "Não dá para saber se entrou. Confira a lista.";

const SAFE_AGAIN = "Toque no botão de novo: se já tiver entrado, não grava outra vez.";
const CHANGED =
  "A gravação anterior ficou sem resposta e pode ter entrado. Confira a lista antes. Para gravar estes dados mesmo assim, toque de novo.";

type Answer = "refused" | "none" | "unknown";

function answerOf(err: unknown): Answer {
  if (!(err instanceof ApiError)) {
    return "none";
  }
  if (err.message === WRITE_UNKNOWN || err.status === 500) {
    return "unknown";
  }
  return err.status >= 400 && err.status < 500 && err.status !== 408 ? "refused" : "none";
}

export interface FormCode {
  send<T>(content: string, post: (headers?: Record<string, string>) => Promise<T>): Promise<T | null>;
  unknown(): boolean;
  release(): void;
}

// formCode é o código das gravações de um formulário aberto. Enquanto os dados forem os
// mesmos, tentar de novo leva o mesmo código e o servidor grava uma vez só. Depois do
// sucesso, ou num formulário novo, o código é outro: dois lançamentos iguais entram.
export function formCode(newId: (() => string) | undefined = codeMaker()): FormCode {
  let last: { content: string; code: string; attempt: number; answer: Answer } | null = null;
  let warned: string | null = null;

  return {
    // Responde null quando o servidor diz que entrou, mas já não tem a resposta.
    async send(content, post) {
      if (!newId) {
        return post();
      }
      const again = last?.content === content ? last : null;
      if (last && !again && last.answer !== "refused" && warned !== content) {
        warned = content;
        throw new Error(CHANGED);
      }
      warned = null;
      const sent = again ?? { content, code: newId(), attempt: 0, answer: "none" as Answer };
      sent.attempt += 1;
      last = sent;
      try {
        const reply = await post({ [writeCodeHeader]: sent.code, [writeAttemptHeader]: String(sent.attempt) });
        last = null;
        return reply;
      } catch (err: unknown) {
        if (err instanceof ApiError && err.message === WRITE_ENTERED) {
          last = null;
          return null;
        }
        sent.answer = answerOf(err);
        throw sent.answer === "none" && !isSwitchedOff(err) ? new Error(`${reasonOf(err)} ${SAFE_AGAIN}`) : err;
      }
    },

    // O servidor não repete este código: só a pessoa, com a lista à vista, sabe se entrou.
    unknown: () => last?.answer === "unknown",
    release: () => {
      last = null;
    },
  };
}
