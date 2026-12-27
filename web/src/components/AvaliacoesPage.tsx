import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Eye, EyeOff, MessageSquare, MessageSquareReply, Star } from "lucide-react";
import {
  hideReview,
  listReviews,
  markReviewsSeen,
  replyReview,
  showReview,
  type Review,
  type ReviewHideReason,
  type ReviewList,
} from "../api";
import { fullStamp } from "../format";
import {
  averageValue,
  byFilter,
  countText,
  isLow,
  isUnanswered,
  reviewTotals,
  starCounts,
  starText,
  type ReviewFilter,
} from "../reviews";
import { StaleContext, useListReader } from "../staleList";
import { useWrite } from "../useWrite";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import WriteError from "./WriteError";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Chip } from "./ui/chip";
import { ConfirmDialog } from "./ui/confirm";
import { Kpi } from "./ui/kpi";
import { Select } from "./ui/select";

const hideLabels: Record<ReviewHideReason, string> = {
  spam: "Spam",
  ofensa: "Ofensa",
};

const maxReply = 1000;

// Tela Avaliações (lote 257): as avaliações que os clientes mandaram pelo link da página
// do pedido. Responder aparece no site; ocultar só por spam ou ofensa.
export default function AvaliacoesPage({
  onSeen,
  onOpenOrder,
}: {
  onSeen?: () => void;
  onOpenOrder?: (orderId: string) => void;
}) {
  const [data, setData] = useState<ReviewList | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  // As que chegaram sem ser vistas ficam marcadas como novas enquanto a tela está aberta.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const marked = useRef(false);
  const { error, stale, load, saved } = useListReader(
    listReviews,
    (r) => {
      setData(r);
      if (!marked.current) {
        marked.current = true;
        const unseen = r.reviews.filter((x) => !x.seen).map((x) => x.orderId);
        setFresh(new Set(unseen));
        if (unseen.length > 0) {
          markReviewsSeen()
            .then(() => onSeen?.())
            .catch(() => {
              // sem gravar a vista, o contador do menu continua aceso; nada se perde
              marked.current = false;
            });
        }
      }
    },
    "Tente de novo em instantes.",
  );

  useEffect(() => {
    load();
  }, [load]);

  const loadError = error && <LoadError onRetry={load}>{`Não carregou as avaliações. ${error}`}</LoadError>;
  if (!data) {
    return loadError || <EmptyState>Carregando as avaliações…</EmptyState>;
  }

  const counts = starCounts(data.reviews);
  const totals = reviewTotals(data.reviews);
  const visible = byFilter(data.reviews, filter);
  const chip = (f: ReviewFilter, label: string, n: number) => (
    <Chip key={String(f)} active={filter === f} onClick={() => setFilter(f)} className="shrink-0 whitespace-nowrap">
      {label} · {n}
    </Chip>
  );

  return (
    <StaleContext.Provider value={stale}>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-slate-400">
          Avaliações que os clientes mandaram pelo link da página do pedido, depois de receber. Sua resposta aparece no
          site, embaixo da avaliação. Ocultar é só para spam ou ofensa: nota baixa nunca é motivo para esconder.
        </p>
        <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
          <Kpi
            icon={<Star className="h-5 w-5" />}
            label="Média no site"
            value={averageValue(data.average, data.count)}
            sub={`${countText(data.count)}, sem as ocultas`}
          />
          <Kpi
            icon={<AlertTriangle className="h-5 w-5" />}
            label="Nota 1 a 3 sem resposta"
            value={String(totals.lowUnanswered)}
            sub={totals.lowUnanswered > 0 ? "responda estas primeiro" : "nenhuma esperando"}
            className={totals.lowUnanswered > 0 ? "bg-amber-500/15" : undefined}
          />
          <Kpi
            icon={<MessageSquare className="h-5 w-5" />}
            label="Sem resposta"
            value={String(totals.unanswered)}
            sub={`de ${data.count} no site`}
          />
          <Kpi icon={<EyeOff className="h-5 w-5" />} label="Ocultas" value={String(totals.hidden)} sub="spam ou ofensa" />
        </div>
        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
          {chip("all", "Todas", data.reviews.length)}
          {chip("unanswered", "Sem resposta", totals.unanswered)}
          {chip("low", "Nota 1 a 3", totals.low)}
          {([5, 4, 3, 2, 1] as const).map((n) => chip(n, `${n} ★`, counts[n]))}
          {chip("hidden", "Ocultas", totals.hidden)}
        </div>
        {loadError}
        {visible.length === 0 ? (
          <EmptyState>
            {data.reviews.length === 0
              ? "Nenhuma avaliação ainda. Elas chegam quando um cliente avalia pelo link da página do pedido."
              : "Nenhuma avaliação neste filtro."}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {visible.map((r) => (
              <ReviewCard
                key={r.orderId}
                review={r}
                fresh={fresh.has(r.orderId)}
                onChanged={() => saved(r.orderId)}
                onOpenOrder={onOpenOrder}
              />
            ))}
          </div>
        )}
      </div>
    </StaleContext.Provider>
  );
}

function ReviewCard({
  review: r,
  fresh,
  onChanged,
  onOpenOrder,
}: {
  review: Review;
  fresh: boolean;
  onChanged: () => Promise<void>;
  onOpenOrder?: (orderId: string) => void;
}) {
  const { busy, failed, write } = useWrite();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState(r.reply?.texto ?? "");
  const [reason, setReason] = useState<ReviewHideReason | "">("");
  const [confirmHide, setConfirmHide] = useState(false);

  const act = (work: () => Promise<unknown>) =>
    write(async () => {
      await work();
      await onChanged();
    });

  const sendReply = async () => {
    const ok = await act(() => replyReview(r.orderId, text.trim()));
    if (ok) {
      setReplying(false);
    }
  };

  const doHide = async () => {
    if (!reason) {
      return;
    }
    setConfirmHide(false);
    const ok = await act(() => hideReview(r.orderId, reason));
    if (ok) {
      setReason("");
    }
  };

  return (
    <div
      className={`sticker sticker-sm rounded-[12px] bg-panel p-4 ${r.hidden ? "opacity-70" : ""} ${
        isLow(r) ? "border-l-4 border-l-amber-400" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-lg leading-none ${isLow(r) ? "text-amber-300" : "text-emerald-300"}`} aria-label={`${r.stars} de 5`}>
          {starText(r.stars)}
        </span>
        <span className="text-sm font-semibold text-fg">{r.displayName}</span>
        {r.city && <span className="text-[11px] text-slate-500">{r.city}</span>}
        {onOpenOrder ? (
          <button
            type="button"
            onClick={() => onOpenOrder(r.orderId)}
            className="text-[11px] text-brand-label underline underline-offset-2 hover:text-fg max-sm:min-h-11"
          >
            Pedido #{r.orderNumber}
          </button>
        ) : (
          <span className="text-[11px] text-slate-500">· pedido #{r.orderNumber}</span>
        )}
        <span className="text-[11px] text-slate-500">· {fullStamp(r.at)}</span>
        {fresh && <Badge variant={isLow(r) ? "amber" : "sky"}>Nova</Badge>}
        {isUnanswered(r) && <Badge variant="amber">Sem resposta</Badge>}
        {r.hidden && <Badge variant="rose">Oculta: {hideLabels[r.hidden.motivo] ?? r.hidden.motivo}</Badge>}
      </div>

      {r.comment ? (
        <p className="mt-2 whitespace-pre-line text-sm text-slate-200">{r.comment}</p>
      ) : (
        <p className="mt-2 text-sm italic text-slate-500">Sem comentário.</p>
      )}

      {r.items && r.items.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {r.items.map((it) => (
            <li key={it.linha} className="text-[11px] text-slate-400">
              <span className="text-slate-300">{starText(it.nota)}</span> {it.nome}
            </li>
          ))}
        </ul>
      )}

      {r.reply && !replying && (
        <div className="mt-3 rounded-[8px] border-2 border-outline/40 bg-raised px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Resposta da Collecta · {fullStamp(r.reply.em)}</div>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-200">{r.reply.texto}</p>
        </div>
      )}

      {replying && (
        <div className="mt-3 space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={maxReply}
            disabled={busy}
            placeholder="Resposta pública: aparece no site embaixo desta avaliação"
            className="flex w-full rounded-[8px] border-2 border-outline bg-panel px-3 py-2 text-sm text-fg transition-colors placeholder:text-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <div className="flex items-start justify-between gap-3 text-[11px] text-slate-500">
            <span>Aparece no site com o nome Collecta. Não escreva telefone, endereço ou dados do pedido.</span>
            <span className="shrink-0 tabular-nums">
              {text.length}/{maxReply}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={sendReply} className="max-sm:h-11">
              {text.trim() ? "Publicar resposta" : "Tirar resposta"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              whileStale
              className="max-sm:h-11"
              onClick={() => {
                setReplying(false);
                setText(r.reply?.texto ?? "");
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!replying && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setReplying(true)} className="max-sm:h-11 max-sm:w-full">
            <MessageSquareReply />
            {r.reply ? "Editar resposta" : "Responder"}
          </Button>
        )}
        {r.hidden ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => showReview(r.orderId))} className="max-sm:h-11">
            <Eye />
            Mostrar de novo
          </Button>
        ) : (
          <div className="flex items-center gap-2 max-sm:w-full">
            <div className="w-[150px] max-sm:flex-1">
              <Select
                aria-label="Motivo para ocultar"
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value as ReviewHideReason | "")}
                className="h-8 text-xs max-sm:h-11"
              >
                <option value="">Ocultar por…</option>
                <option value="spam">Spam</option>
                <option value="ofensa">Ofensa</option>
              </Select>
            </div>
            <Button size="sm" variant="ghost" disabled={busy || !reason} onClick={() => setConfirmHide(true)} className="max-sm:h-11">
              <EyeOff />
              Ocultar
            </Button>
          </div>
        )}
      </div>
      <WriteError className="mt-2">{failed}</WriteError>

      {confirmHide && reason && (
        <ConfirmDialog
          title="Ocultar esta avaliação do site?"
          confirm={`Ocultar por ${hideLabels[reason].toLowerCase()}`}
          onConfirm={doHide}
          onCancel={() => setConfirmHide(false)}
        >
          <p>Ela sai do site e da média da loja. Dá para mostrar de novo depois.</p>
          <p>Só use para spam ou ofensa. Nota baixa não é motivo para esconder.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
