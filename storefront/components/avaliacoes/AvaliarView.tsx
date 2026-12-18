"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { StarPicker, StarRow } from "@/components/avaliacoes/Stars";
import Container from "@/components/ui/Container";
import DeadEnd, { DEAD_END_BUTTON } from "@/components/ui/DeadEnd";
import {
  COMMENT_MAX,
  deadReason,
  itemQuestion,
  reviewBody,
  sendErrorText,
  starText,
  type DeadReason,
  type ReviewForm,
  type SendErrorPlace,
} from "@/lib/avaliacoes";
import { whatsappURL } from "@/lib/whatsapp";

// Lote 257 (B1): a página de avaliar um pedido entregue. Um cartão só, no padrão da
// página do pedido. Só a nota da loja é obrigatória. Nada do que foi marcado some
// depois de um erro. Sem cupom nem brinde.

type State =
  | { kind: "loading" }
  | { kind: "dead"; reason: DeadReason }
  | { kind: "down"; busy: boolean }
  | { kind: "form"; form: ReviewForm }
  | { kind: "thanks"; form: ReviewForm; nota: number };

const DOWN_TEXT = "A loja não respondeu agora. Seu link continua valendo: toque em TENTAR DE NOVO em alguns minutos.";
const BUSY_TEXT = "Muitas tentativas seguidas. Seu link continua valendo: espere 10 minutos e toque em TENTAR DE NOVO.";

export default function AvaliarView({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    fetch(`/api/avaliar/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const dead = deadReason(res.status);
        if (dead) {
          setState({ kind: "dead", reason: dead });
          return;
        }
        if (!res.ok) {
          setState({ kind: "down", busy: res.status === 429 });
          return;
        }
        const form = (await res.json()) as ReviewForm;
        if (!Number.isInteger(form?.pedido) || !Array.isArray(form.itens)) {
          setState({ kind: "down", busy: false });
          return;
        }
        setState({ kind: "form", form });
      })
      .catch(() => setState({ kind: "down", busy: false }));
  }, [token]);

  switch (state.kind) {
    case "loading":
      return (
        <Container narrow className="py-16">
          <p role="status" className="text-center font-pixel text-[10px] text-brand-soft animate-blink">
            ABRINDO SEU PEDIDO...
          </p>
        </Container>
      );
    case "dead":
      return <Dead reason={state.reason} />;
    case "down":
      return (
        <DeadEnd title="Não conseguimos abrir sua avaliação" text={state.busy ? BUSY_TEXT : DOWN_TEXT}>
          <button type="button" onClick={() => window.location.reload()} className={`${DEAD_END_BUTTON.main} cursor-pointer`}>
            TENTAR DE NOVO
          </button>
          <WhatsAppLink
            href={whatsappURL("Olá! Tentei abrir o link para avaliar meu pedido e não abriu. Podem me ajudar?")}
            origin="avaliar_fora_do_ar"
            className={DEAD_END_BUTTON.whatsapp}
          >
            FALAR NO WHATSAPP
          </WhatsAppLink>
        </DeadEnd>
      );
    case "form":
      return (
        <Form
          token={token}
          form={state.form}
          onDone={(nota) => setState({ kind: "thanks", form: state.form, nota })}
          onDead={(reason) => setState({ kind: "dead", reason })}
        />
      );
    case "thanks":
      return <Thanks form={state.form} nota={state.nota} />;
  }
}

function Card({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <Container narrow className="py-12 max-sm:py-6">
      <div
        className="sticker sticker-5 mx-auto max-w-3xl rounded-[18px] bg-surface p-6 max-[379px]:px-4 sm:p-9"
        style={{ ["--sh" as string]: "8px" }}
      >
        <div className="font-pixel text-[9px] text-brand">{eyebrow}</div>
        <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-white sm:text-[40px]">{title}</h1>
        {children}
      </div>
    </Container>
  );
}

function Form({
  token,
  form,
  onDone,
  onDead,
}: {
  token: string;
  form: ReviewForm;
  onDone: (nota: number) => void;
  onDead: (reason: DeadReason) => void;
}) {
  const [nota, setNota] = useState(0);
  const [itens, setItens] = useState<Record<number, number>>({});
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ place: SendErrorPlace; text: string } | null>(null);
  const starsBox = useRef<HTMLDivElement>(null);
  const firstStar = useRef<HTMLButtonElement>(null);
  const sendBlock = useRef<HTMLDivElement>(null);
  const sent = useRef(false);

  const chooseStore = (n: number) => {
    setNota(n);
    if (error?.place === "stars") {
      setError(null);
    }
  };

  // Teclado do celular: com o foco no comentário, o bloco comentário + aviso + ENVIAR
  // termina à vista. De novo depois que o teclado abre e a área visível encolhe.
  const liftSend = () => {
    const lift = () => sendBlock.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    lift();
    window.setTimeout(lift, 350);
  };

  const send = async () => {
    if (sending || sent.current) {
      return;
    }
    if (nota < 1) {
      setError({ place: "stars", text: "Escolha de 1 a 5 estrelas para a loja." });
      starsBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      firstStar.current?.focus({ preventScroll: true });
      return;
    }
    setSending(true);
    setError(null);
    let res: Response;
    try {
      res = await fetch(`/api/avaliar/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewBody(nota, comment, itens)),
      });
    } catch {
      setSending(false);
      setError(sendErrorText(0, undefined));
      return;
    }
    if (res.status === 201) {
      sent.current = true;
      window.scrollTo({ top: 0 });
      onDone(nota);
      return;
    }
    const dead = deadReason(res.status);
    if (dead) {
      onDead(dead);
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setSending(false);
    setError(sendErrorText(res.status, data.error));
  };

  const errorAt = (place: SendErrorPlace) =>
    error?.place === place ? (
      <p role="alert" className="mt-2 text-sm font-bold text-brand">
        {error.text}
      </p>
    ) : null;

  return (
    <Card eyebrow={`PEDIDO #${form.pedido} · ENTREGUE`} title="Como foi comprar na Collecta?">
      <p className="mt-2 text-[15px] text-muted">Leva menos de 1 minuto. Só a nota da loja é obrigatória.</p>

      <div ref={starsBox} className="mt-6 scroll-mt-24">
        <p id="nota-loja" className="text-sm font-bold text-white">
          Sua nota para a loja
        </p>
        <div className="mt-2">
          <StarPicker value={nota} onChange={chooseStore} label="Sua nota para a loja" big firstRef={firstStar} describedBy="nota-loja-texto" />
        </div>
        <p id="nota-loja-texto" aria-live="polite" className="mt-1 text-sm text-muted">
          {nota ? starText(nota) : "Toque numa estrela"}
        </p>
        {errorAt("stars")}
      </div>

      {form.itens.length > 0 && (
        <div className="mt-7 border-t-[3px] border-brand pt-5">
          <h2 className="font-display text-xl font-bold leading-tight text-white">Os itens chegaram como no anúncio?</h2>
          <p className="mt-1 text-sm text-muted">Opcional. Uma nota por item. Ela aparece na página do produto.</p>
          <ul className="mt-4 space-y-4">
            {form.itens.map((it) => (
              <li key={it.linha} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <ItemPhoto src={it.imagem} />
                  <div className="min-w-0">
                    <span className="line-clamp-2 font-display text-base font-bold leading-tight text-white [overflow-wrap:anywhere]">
                      {it.qtd > 1 ? `${it.qtd}× ` : ""}
                      {it.nome}
                    </span>
                    {it.meta && <span className="block truncate text-xs text-muted">{it.meta}</span>}
                  </div>
                </div>
                <StarPicker
                  value={itens[it.linha] ?? 0}
                  onChange={(n) => setItens((prev) => ({ ...prev, [it.linha]: n }))}
                  label={`${itemQuestion(it.tipo)} ${it.nome}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div ref={sendBlock} className="mt-7 border-t-[3px] border-brand pt-5">
        <label htmlFor="comentario" className="text-sm font-bold text-white">
          Comentário (opcional)
        </label>
        <textarea
          id="comentario"
          rows={4}
          maxLength={COMMENT_MAX}
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            if (error?.place === "comment") {
              setError(null);
            }
          }}
          onFocus={liftSend}
          placeholder="Conte como foi: embalagem, prazo, estado das cartas."
          aria-describedby="comentario-contador"
          className="mt-2 block w-full rounded-[10px] border-[3px] border-outline bg-ink px-3 py-2 text-base text-white placeholder:text-faint focus:border-brand focus:outline-none"
        />
        <p id="comentario-contador" className="mt-1 text-right text-xs text-muted">
          {comment.length}/{COMMENT_MAX}
        </p>
        {errorAt("comment")}
        <p className="mt-4 text-sm text-[#c9c9d1]">
          Sua avaliação aparece no site como{" "}
          <strong className="text-white">
            {form.nomeExibido}
            {form.cidade ? ` · ${form.cidade}` : ""}
          </strong>
          . Telefone, e-mail e endereço nunca aparecem.
        </p>
        <button
          type="button"
          onClick={send}
          disabled={sending}
          className="arcade-press sticker mt-5 flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-[10px] bg-brand px-8 font-pixel text-[11px] text-white [--sh:5px] disabled:cursor-default disabled:opacity-60 sm:inline-flex sm:w-auto"
        >
          {sending ? "ENVIANDO..." : "ENVIAR"}
        </button>
        {errorAt("button")}
        <p className="mt-5 text-xs text-faint">
          A Collecta pode responder em público. Uma avaliação só sai do site se for spam ou ofensa, nunca por nota baixa.
        </p>
      </div>
    </Card>
  );
}

function ItemPhoto({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <span aria-hidden className="art-stripes-90 block h-14 w-14 shrink-0 rounded-[8px] border-[3px] border-outline bg-royal" />;
  }
  return (
    <img
      src={src}
      alt=""
      width={56}
      height={56}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-14 w-14 shrink-0 rounded-[8px] border-[3px] border-outline bg-outline object-contain"
    />
  );
}

function Thanks({ form, nota }: { form: ReviewForm; nota: number }) {
  return (
    <Card eyebrow={`PEDIDO #${form.pedido} · AVALIADO`} title="Obrigado pela avaliação!">
      <p className="mt-4 flex items-center gap-3">
        <StarRow value={nota} size={28} />
        <span className="text-sm text-muted">{starText(nota)}</span>
      </p>
      <p className="mt-4 text-[15px] text-[#c9c9d1]">
        Ela já aparece no site com o nome {form.nomeExibido}. Se a loja responder, a resposta fica embaixo dela.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Link href="/" className={DEAD_END_BUTTON.main}>
          VOLTAR PARA A LOJA
        </Link>
        <Link href="/sobre#avaliacoes" className="inline-flex min-h-11 items-center text-sm text-white underline underline-offset-4">
          ver o que dizem os clientes
        </Link>
      </div>
    </Card>
  );
}

function Dead({ reason }: { reason: DeadReason }) {
  if (reason === "done") {
    return (
      <DeadEnd
        title="Você já avaliou este pedido"
        text="Obrigado! Cada pedido recebe uma avaliação só. Ela já está no site junto com as outras."
      >
        <Link href="/" className={DEAD_END_BUTTON.main}>
          VOLTAR PARA A LOJA
        </Link>
        <Link href="/sobre#avaliacoes" className={DEAD_END_BUTTON.link}>
          VER AVALIACOES
        </Link>
      </DeadEnd>
    );
  }
  if (reason === "not_yet") {
    return (
      <DeadEnd
        title="Seu pedido ainda não chegou"
        text="Você poderá avaliar quando ele for entregue. Enquanto isso, acompanhe o envio na página do pedido."
      >
        <Link href={orderPage()} className={DEAD_END_BUTTON.main}>
          VER MEU PEDIDO
        </Link>
        <WhatsAppLink
          href={whatsappURL("Olá! Quero avaliar meu pedido, mas o site diz que ele ainda não chegou. Podem me ajudar?")}
          origin="avaliar_nao_entregue"
          className={DEAD_END_BUTTON.whatsapp}
        >
          FALAR NO WHATSAPP
        </WhatsAppLink>
      </DeadEnd>
    );
  }
  return (
    <DeadEnd
      title="Link de avaliação não encontrado"
      text="Este link não existe ou está incompleto. Abra a página do seu pedido para achar o link certo, ou fale com a gente no WhatsApp."
    >
      <Link href="/" className={DEAD_END_BUTTON.main}>
        VOLTAR PARA A LOJA
      </Link>
      <WhatsAppLink
        href={whatsappURL("Olá! O link para avaliar meu pedido não abriu. Podem me ajudar?")}
        origin="avaliar_link_invalido"
        className={DEAD_END_BUTTON.whatsapp}
      >
        FALAR NO WHATSAPP
      </WhatsAppLink>
    </DeadEnd>
  );
}

/**
 * A página do pedido de onde a pessoa veio (o link só aparece nela). Sem ela no
 * histórico, a lista de pedidos da conta. A página só monta isto no navegador.
 */
function orderPage(): string {
  try {
    const from = new URL(document.referrer);
    if (from.origin === window.location.origin && /^\/pedido\/[a-f0-9]{16}$/.test(from.pathname)) {
      return from.pathname;
    }
  } catch {
    // sem referrer: segue para a lista
  }
  return "/conta/pedidos";
}
