"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Field from "@/components/checkout/Field";
import UFSelect from "@/components/checkout/UFSelect";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { ChoiceCard } from "@/components/checkout/steps";
import Container from "@/components/ui/Container";
import { businessDaysLabel } from "@/lib/christmas";
import {
  carriersOf,
  cents,
  cheapestFirst,
  digits,
  isPickup,
  lookupCEP,
  maskCEP,
  maskCPF,
  maskPhone,
  orderErrorText,
  replyBody,
  serviceLabel,
  validateAddress,
  validateBuyer,
  type Address,
  type Buyer,
  type ShippingOption,
} from "@/lib/checkout";
import {
  cofreAviso,
  cofreBarra,
  cofreBotao,
  cofreContagem,
  cofreData,
  cofreDiaMes,
  cofreErro,
  cofreItemMeta,
  cofreProxima,
  cofreView,
  type CofrePedido,
  type CofreView,
} from "@/lib/cofre";
import { brl } from "@/lib/format";
import { freeShippingMinLabel } from "@/lib/free-shipping";
import { deviceID, loadDeviceScript } from "@/lib/mercadopago-device";
import { STORE_WHATSAPP_URL } from "@/lib/store";

const LOGIN = "/conta/entrar?next=/conta/cofre";
const MUDOU = "Seu cofre mudou. Confira e tente de novo.";
const EMPTY_ADDRESS: Address = { cep: "", street: "", number: "", complement: "", district: "", city: "", state: "" };

type Phase = "loading" | "error" | "ready";

// Lote 258 B3: "Meu cofre". Primeiro quanto tem guardado e o ENVIAR MEU COFRE; depois um
// cartão por pedido. O envio abre na mesma página: entrega ou retirada, dados e o frete.
export default function CofreAccount({ buyer: initialBuyer }: { buyer: Buyer }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<CofreView | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [released, setReleased] = useState<number | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cofre", { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign(LOGIN);
        return;
      }
      const v = res.ok ? cofreView(await res.json()) : null;
      if (!v) {
        setPhase("error");
        return;
      }
      setView(v);
      setPhase("ready");
    } catch {
      setPhase("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = (text: string | null) => {
    setSending(false);
    setNotice(text);
    void load();
    top.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Container className="py-9">
      <div ref={top} className="scroll-mt-4">
        <div className="font-pixel text-[9px] text-brand">PLAYER 1 · MEU COFRE</div>
        <h1 className="mt-2 font-display text-4xl font-bold leading-none text-white sm:text-[52px]">Meu cofre</h1>
        <p className="mt-3 text-[15px] text-muted">
          Suas compras guardadas na loja. Envie tudo junto quando quiser, com um frete só.
        </p>
      </div>

      {notice && (
        <p role="status" className="mt-5 rounded-[10px] border-[3px] border-brand px-3 py-2.5 text-sm font-bold text-white">
          {notice}
        </p>
      )}

      {released !== null && (
        <section className="sticker sticker-5 mt-6 rounded-[16px] border-brand bg-outline p-5 sm:p-7 [--sh:8px]" role="status">
          <div className="font-pixel text-[9px] text-brand">COFRE ENVIADO</div>
          <p className="mt-3 text-[15px] text-white">
            Pronto! Seu cofre saiu para envio no pedido #{released}. Você acompanha em Meus pedidos.
          </p>
          <Link
            href="/conta/pedidos"
            className="arcade-press sticker mt-5 inline-flex min-h-[48px] items-center rounded-[10px] bg-brand px-5 font-pixel text-[10px] text-white [--sh:5px]"
          >
            MEUS PEDIDOS
          </Link>
        </section>
      )}

      {phase === "loading" && <p className="mt-8 text-sm text-muted">Carregando seu cofre...</p>}
      {phase === "error" && (
        <div className="mt-8" role="status">
          <p className="text-sm text-white">Não conseguimos abrir seu cofre agora.</p>
          <button
            type="button"
            onClick={() => {
              setPhase("loading");
              void load();
            }}
            className="arcade-press sticker mt-3 min-h-[48px] rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white [--sh:4px]"
          >
            TENTAR DE NOVO
          </button>
        </div>
      )}

      {phase === "ready" && view && view.orders.length === 0 && released === null && <Empty keepDays={view.keepDays} />}

      {phase === "ready" && view && view.orders.length > 0 && !sending && (
        <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
          <Summary
            view={view}
            onSend={() => {
              setNotice(null);
              setSending(true);
              top.current?.scrollIntoView({ block: "start" });
            }}
          />
          <div className="grid gap-6 lg:col-start-1 lg:row-start-1">
            {view.orders.map((o) => (
              <OrderCard key={o.id || o.number} order={o} />
            ))}
            <p className="text-sm text-muted">
              {view.keepDays > 0
                ? `Cada pedido fica guardado até ${view.keepDays} dias depois da compra. `
                : "Cada pedido fica guardado até a data limite. "}
              Dúvida?{" "}
              <WhatsAppLink href={STORE_WHATSAPP_URL} origin="cofre" className="underline underline-offset-4">
                Fale com a gente no WhatsApp
              </WhatsAppLink>
              .
            </p>
          </div>
        </div>
      )}

      {phase === "ready" && view && view.orders.length > 0 && sending && (
        <SendVault
          view={view}
          initialBuyer={initialBuyer}
          onBack={() => setSending(false)}
          onChanged={() => changed(MUDOU)}
          onEmpty={() => changed(null)}
          onReleased={(n) => {
            setReleased(n);
            changed(null);
          }}
        />
      )}
    </Container>
  );
}

function Summary({ view, onSend }: { view: CofreView; onSend: () => void }) {
  const aviso = cofreAviso(view);
  const barra = cofreBarra(view);
  const proxima = cofreProxima(view);
  const tom =
    aviso?.tom === "vencido"
      ? "border-red-500 bg-red-500/15"
      : aviso?.tom === "ultimo"
        ? "border-brand bg-brand/10"
        : "border-amber-400 bg-amber-400/10";
  return (
    <aside className="sticker sticker-5 rounded-[16px] bg-outline p-5 sm:p-6 [--sh:8px] max-lg:order-first lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
      {aviso && (
        <p role="status" className={`mb-5 rounded-[10px] border-[3px] px-3 py-2.5 text-[13px] font-bold text-white ${tom}`}>
          {aviso.texto}
        </p>
      )}
      <div className="font-pixel text-[9px] text-brand-soft">NO COFRE</div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-[28px] font-bold leading-none text-white">{brl(cents(view.pixBRL))}</span>
        <span className="text-sm font-bold text-muted">no Pix</span>
      </p>
      <p className="mt-2 text-sm text-muted">{cofreContagem(view)}</p>
      {barra && (
        <div className="mt-4 rounded-[10px] border-[3px] border-brand bg-surface p-3" aria-live="polite">
          <p className="text-[13px] text-white">
            {barra.liberado
              ? "Frete grátis liberado na opção mais barata."
              : `Faltam ${brl(cents(barra.faltaBRL))} para o frete grátis.`}
          </p>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-outline"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barra.pct}
            aria-label="Progresso para o frete grátis"
          >
            <div className="h-full bg-brand" style={{ width: `${barra.pct}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Frete grátis na opção mais barata a partir de {freeShippingMinLabel(view.freeShippingMinBRL)} no Pix, somando o
            cofre e o que você comprar junto.
          </p>
        </div>
      )}
      {proxima && (
        <p className="mt-4 text-sm text-white">
          Data limite mais próxima: <strong>{proxima}</strong>
        </p>
      )}
      {view.pendingShip && (
        <p className="mt-4 text-sm text-white">
          O frete do envio pedido #{view.pendingShip.number} ainda não foi pago.{" "}
          <Link href={`/pedido/${view.pendingShip.id}`} className="text-brand-soft underline underline-offset-4">
            Ver o pagamento
          </Link>
        </p>
      )}
      <button
        type="button"
        onClick={onSend}
        className="arcade-press sticker mt-5 flex h-[52px] w-full items-center justify-center rounded-[10px] bg-brand font-pixel text-[11px] text-white [--sh:5px]"
      >
        ENVIAR MEU COFRE
      </button>
      <p className="mt-3 text-xs text-muted">
        Na próxima tela você escolhe como receber: entrega ou retirada em Goiânia. Os itens já estão pagos; só o frete é
        cobrado.
      </p>
    </aside>
  );
}

function OrderCard({ order }: { order: CofrePedido }) {
  const guardado = cofreDiaMes(order.paidAt);
  const ate = cofreData(order.until);
  return (
    <article
      className={`sticker sticker-5 rounded-[16px] bg-outline p-5 sm:p-6 [--sh:8px] ${order.overdue ? "border-red-500" : ""}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-[3px] border-white pb-3">
        <h2 className="font-display text-xl font-bold text-white">Pedido #{order.number}</h2>
        <p className="text-sm text-muted">
          {guardado && `guardado em ${guardado}`}
          {guardado && ate && " · "}
          {ate && (
            <>
              até <strong className="text-white">{ate}</strong>
            </>
          )}
        </p>
      </header>
      <ul className="divide-y-[3px] divide-white">
        {order.lines.map((l, i) => {
          const meta = cofreItemMeta(l);
          return (
            <li key={`${l.name}-${i}`} className="flex items-center gap-4 py-3 last:pb-0">
              {l.imageURL ? (
                <img
                  src={l.imageURL}
                  alt={l.name}
                  width={64}
                  height={90}
                  loading="lazy"
                  className="h-[90px] w-16 shrink-0 rounded-[6px] border-[3px] border-outline bg-white object-cover"
                />
              ) : (
                <span className="art-stripes-90 block h-[90px] w-16 shrink-0 rounded-[6px] border-[3px] border-outline bg-royal" aria-hidden />
              )}
              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <span className="block font-display text-base font-bold leading-tight text-white [overflow-wrap:anywhere]">
                    {l.name}
                  </span>
                  {meta && <span className="block text-xs text-muted">{meta}</span>}
                </div>
                <span className="mt-2 block shrink-0 font-pixel text-[10px] text-white sm:mt-0">
                  {brl(cents(l.unitBRL * l.qty))}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function Empty({ keepDays }: { keepDays: number }) {
  return (
    <section className="sticker sticker-5 mt-7 max-w-2xl rounded-[16px] bg-outline p-5 sm:p-7 [--sh:8px]">
      <h2 className="font-display text-2xl font-bold text-white">Seu cofre está vazio</h2>
      <p className="mt-3 text-[15px] text-[#c9c9d1]">
        Na entrega do checkout, escolha <strong className="text-white">Guardar no meu cofre</strong>. A compra fica
        guardada aqui{keepDays > 0 ? ` até ${keepDays} dias` : ""}, sem frete agora.
      </p>
      <Link
        href="/singles"
        className="arcade-press sticker mt-5 inline-flex min-h-[48px] items-center rounded-[10px] bg-brand px-5 font-pixel text-[10px] text-white [--sh:5px]"
      >
        VER CARTAS
      </Link>
    </section>
  );
}

type AddressErrors = Partial<Record<keyof Address, string>>;
type BuyerErrors = Partial<Record<keyof Buyer, string>>;

function SendVault({
  view,
  initialBuyer,
  onBack,
  onChanged,
  onEmpty,
  onReleased,
}: {
  view: CofreView;
  initialBuyer: Buyer;
  onBack: () => void;
  onChanged: () => void;
  onEmpty: () => void;
  onReleased: (order: number) => void;
}) {
  const [address, setAddress] = useState<Address>(EMPTY_ADDRESS);
  const [buyer, setBuyer] = useState<Buyer>(initialBuyer);
  const [carriers, setCarriers] = useState<ShippingOption[] | null>(null);
  const [pickup, setPickup] = useState<ShippingOption | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [chosenID, setChosenID] = useState<number | null>(null);
  const [payment, setPayment] = useState<"pix" | "card">("pix");
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({});
  const [buyerErrors, setBuyerErrors] = useState<BuyerErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tries, setTries] = useState(0);
  const cepDigits = digits(address.cep);
  const hasCEP = cepDigits.length === 8;

  useEffect(() => {
    loadDeviceScript();
  }, []);

  // Asks the server for the vault's options; null on an error the page handles itself.
  const quote = useCallback(
    async (cep: string): Promise<{ services: ShippingOption[]; failed: boolean } | null> => {
      const res = await fetch("/api/cofre/frete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cep }),
      });
      const data = (await replyBody(res)) as { services?: ShippingOption[]; carriersFailed?: boolean; error?: string };
      const erro = cofreErro(data.error);
      if (erro === "login" || res.status === 401) {
        window.location.assign(LOGIN);
        return null;
      }
      if (erro === "vazio") {
        onEmpty();
        return null;
      }
      if (!res.ok) {
        throw new Error(data.error ?? "frete indisponível");
      }
      return { services: data.services ?? [], failed: data.carriersFailed === true };
    },
    [onEmpty],
  );

  // The pickup comes from the quote without CEP, once.
  useEffect(() => {
    let cancelled = false;
    quote("")
      .then((r) => {
        if (!cancelled && r) {
          setPickup(r.services.find((s) => isPickup(s.serviceID)) ?? null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [quote]);

  useEffect(() => {
    if (!hasCEP) {
      setCarriers(null);
      setQuoting(false);
      setChosenID((id) => (id !== null && id >= 0 ? null : id));
      return;
    }
    let cancelled = false;
    setQuoting(true);
    setQuoteFailed(false);
    quote(cepDigits)
      .then((r) => {
        if (cancelled || !r) {
          return;
        }
        const found = r.failed ? [] : cheapestFirst(carriersOf(r.services));
        setCarriers(found);
        setQuoteFailed(r.failed);
        setPickup((p) => r.services.find((s) => isPickup(s.serviceID)) ?? p);
        setChosenID((id) => (id === null || id < 0 || found.some((s) => s.serviceID === id) ? id : null));
      })
      .catch(() => {
        if (!cancelled) {
          setCarriers([]);
          setQuoteFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setQuoting(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasCEP, cepDigits, quote, tries]);

  const onCEP = async (raw: string) => {
    const cep = maskCEP(raw);
    setNotice(null);
    setAddress((a) => ({ ...a, cep }));
    setAddressErrors((e) => ({ ...e, cep: undefined }));
    if (digits(cep).length === 8) {
      const found = await lookupCEP(cep);
      if (found) {
        setAddress((a) =>
          digits(a.cep) === digits(cep)
            ? {
                ...a,
                street: a.street || found.street,
                district: a.district || found.district,
                city: found.city || a.city,
                state: found.state || a.state,
              }
            : a,
        );
      }
    }
  };

  const setAddressField = (key: keyof Address, value: string) => {
    setAddress((a) => ({ ...a, [key]: value }));
    setAddressErrors((e) => ({ ...e, [key]: undefined }));
  };
  const setBuyerField = (key: keyof Buyer, value: string) => {
    setBuyer((b) => ({ ...b, [key]: value }));
    setBuyerErrors((e) => ({ ...e, [key]: undefined }));
  };

  const chosen =
    chosenID === null
      ? null
      : isPickup(chosenID)
        ? pickup
        : (carriers?.find((s) => s.serviceID === chosenID) ?? null);
  const picking = chosen !== null && isPickup(chosen.serviceID);
  const priceBRL = chosen ? chosen.priceBRL : null;

  const submit = async () => {
    if (!chosen) {
      setNotice(hasCEP ? "Escolha como quer receber." : "Digite o CEP ou escolha a retirada em Goiânia.");
      return;
    }
    const ae = picking ? {} : validateAddress(address);
    const be = validateBuyer(buyer);
    setAddressErrors(ae);
    setBuyerErrors(be);
    if (Object.values(ae).some(Boolean) || Object.values(be).some(Boolean)) {
      setNotice("Confira os campos marcados.");
      return;
    }
    setSubmitting(true);
    setNotice(null);
    let leaving = false;
    try {
      const res = await fetch("/api/cofre/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orders: view.orders.map((o) => o.number),
          buyer,
          address: picking ? EMPTY_ADDRESS : { ...address, cep: cepDigits },
          shipping: { serviceID: chosen.serviceID, priceBRL: chosen.priceBRL },
          paymentMethod: payment,
          deviceId: deviceID(),
        }),
      });
      const data = (await replyBody(res)) as {
        released?: boolean;
        order?: number;
        initPoint?: string;
        error?: string;
      };
      if (res.ok && data.released) {
        onReleased(typeof data.order === "number" ? data.order : view.orders[0].number);
        return;
      }
      if (res.ok && data.initPoint) {
        leaving = true;
        window.location.assign(data.initPoint);
        return;
      }
      const erro = cofreErro(data.error);
      if (erro === "login" || res.status === 401) {
        leaving = true;
        window.location.assign(LOGIN);
      } else if (erro === "vazio") {
        onEmpty();
      } else if (erro === "mudou") {
        onChanged();
      } else {
        setNotice(orderErrorText(data.error));
      }
    } catch {
      setNotice("Sem conexão com a loja. Tente de novo em instantes.");
    } finally {
      if (!leaving) {
        setSubmitting(false);
      }
    }
  };

  return (
    <section className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
      <div className="sticker sticker-5 rounded-[16px] bg-outline p-5 sm:p-7 [--sh:8px]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
        >
          Voltar ao cofre
        </button>
        <h2 className="mt-2 font-display text-2xl font-bold text-white">Enviar meu cofre</h2>
        <p className="mt-2 text-sm text-muted">
          {cofreContagem(view)} · {brl(cents(view.pixBRL))} no Pix. Os itens já estão pagos; só o frete é cobrado.
        </p>

        <h3 className="mb-3 mt-6 font-pixel text-[9px] text-brand-soft">COMO RECEBER</h3>
        <Field
          label="CEP"
          name="cep"
          value={address.cep}
          onChange={(v) => void onCEP(v)}
          error={addressErrors.cep}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={9}
          className="max-w-[220px]"
        />
        {quoting && <p className="mt-3 text-sm text-muted">Calculando o frete...</p>}
        {hasCEP && !quoting && quoteFailed && (
          <div className="mt-3" role="status">
            <p className="text-sm text-white">Não conseguimos cotar o frete agora.</p>
            <button
              type="button"
              onClick={() => setTries((n) => n + 1)}
              className="arcade-press sticker mt-3 min-h-[48px] rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white [--sh:4px]"
            >
              TENTAR DE NOVO
            </button>
          </div>
        )}
        <div className="mt-4 grid gap-[9px]" role="radiogroup" aria-label="Como receber">
          {hasCEP &&
            !quoting &&
            carriers?.map((s) => {
              const free = s.priceBRL === 0;
              return (
                <ChoiceCard
                  key={s.serviceID}
                  title={serviceLabel(s.company, s.name)}
                  lines={[
                    ...(s.deliveryDays > 0 ? [`${businessDaysLabel(s.deliveryDays)} após a postagem`] : []),
                    ...(free ? ["frete grátis neste envio"] : []),
                  ]}
                  price={free ? "GRATIS" : brl(cents(s.priceBRL))}
                  was={free && s.quotedBRL ? brl(cents(s.quotedBRL)) : undefined}
                  selected={chosenID === s.serviceID}
                  onSelect={() => {
                    setNotice(null);
                    setChosenID(s.serviceID);
                  }}
                />
              );
            })}
          {pickup && (
            <ChoiceCard
              title="Retirar em Goiânia-GO"
              lines={["Você busca. Dia combinado pelo WhatsApp."]}
              price="GRATIS"
              selected={picking}
              onSelect={() => {
                setNotice(null);
                setChosenID(pickup.serviceID);
              }}
            />
          )}
        </div>

        {chosen && !picking && (
          <div className="mt-6 border-t-[3px] border-[#3a3a42] pt-4">
            <h3 className="mb-3 font-pixel text-[9px] text-brand-soft">ENDERECO DE ENTREGA</h3>
            <div className="grid gap-4 sm:grid-cols-6">
              <Field
                label="Rua"
                name="street"
                value={address.street}
                onChange={(v) => setAddressField("street", v)}
                error={addressErrors.street}
                autoComplete="address-line1"
                className="sm:col-span-4"
              />
              <Field
                label="Número"
                name="number"
                value={address.number}
                onChange={(v) => setAddressField("number", v)}
                error={addressErrors.number}
                autoComplete="address-line2"
                className="sm:col-span-2"
              />
              <Field
                label="Complemento"
                name="complement"
                value={address.complement}
                onChange={(v) => setAddressField("complement", v)}
                error={addressErrors.complement}
                className="sm:col-span-3"
              />
              <Field
                label="Bairro"
                name="district"
                value={address.district}
                onChange={(v) => setAddressField("district", v)}
                error={addressErrors.district}
                className="sm:col-span-3"
              />
              <Field
                label="Cidade"
                name="city"
                value={address.city}
                onChange={(v) => setAddressField("city", v)}
                error={addressErrors.city}
                autoComplete="address-level2"
                className="sm:col-span-4"
              />
              <div className="sm:col-span-2">
                <UFSelect value={address.state} onChange={(v) => setAddressField("state", v)} error={addressErrors.state} />
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 border-t-[3px] border-[#3a3a42] pt-4">
          <h3 className="mb-3 font-pixel text-[9px] text-brand-soft">SEUS DADOS</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Nome completo"
              name="name"
              value={buyer.name}
              onChange={(v) => setBuyerField("name", v)}
              error={buyerErrors.name}
              autoComplete="name"
            />
            <Field
              label="E-mail"
              name="email"
              value={buyer.email}
              onChange={(v) => setBuyerField("email", v)}
              error={buyerErrors.email}
              inputMode="email"
              autoComplete="email"
            />
            <Field
              label="Celular"
              name="phone"
              value={buyer.phone}
              onChange={(v) => setBuyerField("phone", maskPhone(v, buyer.phone))}
              error={buyerErrors.phone}
              inputMode="tel"
              autoComplete="tel"
            />
            <Field
              label="CPF"
              name="cpf"
              value={buyer.cpf}
              onChange={(v) => setBuyerField("cpf", maskCPF(v))}
              error={buyerErrors.cpf}
              inputMode="numeric"
            />
          </div>
        </div>

        {priceBRL !== null && priceBRL > 0 && (
          <div className="mt-6 border-t-[3px] border-[#3a3a42] pt-4">
            <h3 className="mb-3 font-pixel text-[9px] text-brand-soft">PAGAMENTO DO FRETE</h3>
            <div className="grid gap-[9px] sm:grid-cols-2" role="radiogroup" aria-label="Pagamento do frete">
              <ChoiceCard
                title="Pix"
                lines={["aprovação na hora"]}
                price={brl(cents(priceBRL))}
                selected={payment === "pix"}
                onSelect={() => setPayment("pix")}
              />
              <ChoiceCard
                title="Cartão de crédito"
                lines={["pelo Mercado Pago"]}
                price={brl(cents(priceBRL))}
                selected={payment === "card"}
                onSelect={() => setPayment("card")}
              />
            </div>
          </div>
        )}

        {notice && (
          <p role="status" className="mt-5 rounded-[10px] border-[3px] border-brand px-3 py-2.5 text-sm text-white">
            {notice}
          </p>
        )}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={submitting || quoting}
          className="arcade-press sticker mt-6 flex h-[52px] w-full items-center justify-center rounded-[10px] bg-brand font-pixel text-[11px] text-white [--sh:5px] disabled:opacity-60"
        >
          {cofreBotao(priceBRL, payment, submitting)}
        </button>
      </div>
    </section>
  );
}
