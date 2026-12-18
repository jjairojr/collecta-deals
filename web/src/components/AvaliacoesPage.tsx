import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, MessageSquareReply } from "lucide-react";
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
import { averageText, byStars, isLow, starCounts, starText } from "../reviews";
import { StaleContext, useListReader } from "../staleList";
import { useWrite } from "../useWrite";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import WriteError from "./WriteError";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Chip } from "./ui/chip";
import { ConfirmDialog } from "./ui/confirm";
import { Select } from "./ui/select";

const hideLabels: Record<ReviewHideReason, string> = {
  spam: "Spam",
  ofensa: "Ofensa",
};

const maxReply = 1000;

// Tela Avaliações (lote 257): as avaliações que os clientes mandaram pelo link da página
// do pedido. Responder aparece no site; ocultar só por spam ou ofensa.
export default function AvaliacoesPage({ onSeen }: { onSeen?: () => void }) {
  const [data, setData] = useState<ReviewList | null>(null);
  const [stars, setStars] = useState<number | null>(null);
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
  const visible = byStars(data.reviews, stars);

  return (
    <StaleContext.Provider value={stale}>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-slate-400">
          Avaliações que os clientes mandaram pelo link da página do pedido, depois de receber. Sua resposta aparece no
          site, embaixo da avaliação. Ocultar é só para spam ou ofensa: nota baixa nunca é motivo para esconder.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-fg">{averageText(data.average, data.count)}</span>
          <span className="text-[11px] text-slate-500">no site, sem contar as ocultas</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={stars === null} onClick={() => setStars(null)}>
            Todas · {data.reviews.length}
          </Chip>
          {[5, 4, 3, 2, 1].map((n) => (
            <Chip key={n} active={stars === n} onClick={() => setStars(n)}>
              {n} {n === 1 ? "estrela" : "estrelas"} · {counts[n as 1 | 2 | 3 | 4 | 5]}
            </Chip>
          ))}
        </div>
        {loadError}
        {visible.length === 0 ? (
          <EmptyState>
            {data.reviews.length === 0
              ? "Nenhuma avaliação ainda. Elas chegam quando um cliente avalia pelo link da página do pedido."
              : "Nenhuma avaliação com essa nota."}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {visible.map((r) => (
              <ReviewCard key={r.orderId} review={r} fresh={fresh.has(r.orderId)} onChanged={() => saved(r.orderId)} />
            ))}
          </div>
        )}
      </div>
    </StaleContext.Provider>
  );
}

function ReviewCard({ review: r, fresh, onChanged }: { review: Review; fresh: boolean; onChanged: () => Promise<void> }) {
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
    <div className={`sticker sticker-sm rounded-[12px] bg-panel p-4 ${r.hidden ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-lg leading-none ${isLow(r) ? "text-amber-300" : "text-emerald-300"}`} aria-label={`${r.stars} de 5`}>
          {starText(r.stars)}
        </span>
        <span className="text-sm font-semibold text-fg">{r.displayName}</span>
        {r.city && <span className="text-[11px] text-slate-500">{r.city}</span>}
        <span className="text-[11px] text-slate-500">· pedido #{r.orderNumber}</span>
        <span className="text-[11px] text-slate-500">· {fullStamp(r.at)}</span>
        {fresh && <Badge variant={isLow(r) ? "amber" : "sky"}>Nova</Badge>}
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
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={sendReply}>
              {text.trim() ? "Publicar resposta" : "Tirar resposta"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              whileStale
              onClick={() => {
                setReplying(false);
                setText(r.reply?.texto ?? "");
              }}
            >
              Cancelar
            </Button>
            <span className="text-[11px] text-slate-500">
              {text.length}/{maxReply}
            </span>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!replying && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setReplying(true)}>
            <MessageSquareReply />
            {r.reply ? "Editar resposta" : "Responder"}
          </Button>
        )}
        {r.hidden ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => showReview(r.orderId))}>
            <Eye />
            Mostrar de novo
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-[150px]">
              <Select
                aria-label="Motivo para ocultar"
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value as ReviewHideReason | "")}
                className="h-8 text-xs"
              >
                <option value="">Ocultar por…</option>
                <option value="spam">Spam</option>
                <option value="ofensa">Ofensa</option>
              </Select>
            </div>
            <Button size="sm" variant="ghost" disabled={busy || !reason} onClick={() => setConfirmHide(true)}>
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
