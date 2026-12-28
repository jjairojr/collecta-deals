import { useCallback, useEffect, useRef, useState } from "react";
import { Truck } from "lucide-react";
import {
  authorizedEvent,
  getGame,
  getGames,
  getStatus,
  setGame as setApiGame,
  triggerRefresh,
  unauthorizedEvent,
  type GameInfo,
  type Status,
} from "./api";
import { isUnauthorized } from "./errors";
import { brandFor, iconOf, isView, ligaLabels, scopeOf, type View } from "./brand";
import SelectionTray from "./components/SelectionTray";
import AppSidebar from "./components/AppSidebar";
import TopBar from "./components/TopBar";
import { ExtraPaymentAlert, MispaidAlert, NoStockAlert, StockWaitAlert } from "./components/OrderAlert";
import PageHeader from "./components/PageHeader";
import ScreenBoundary from "./components/ScreenBoundary";
import TokenCard from "./components/TokenCard";
import { SelectionProvider } from "./selection";
import { lazyScreen } from "./lazyScreen";
import { useOrderAlerts } from "./orderAlerts";
import { unsavedAddress, unsavedCount, unsavedLabel } from "./unsaved";
import { useSyncPending } from "./useSyncPending";
import { useLowReviews } from "./useLowReviews";
import { SidebarInset, SidebarProvider } from "./components/ui/sidebar";
import { Button } from "./components/ui/button";
import { ConfirmDialog } from "./components/ui/confirm";
import { NO_COST_PARAM, NO_COST_SOLD } from "./stockView";
import { viewQuery } from "./viewQuery";

// Cada tela vem do servidor só quando abre.
const DealsPage = lazyScreen(() => import("./components/DealsPage"));
const TrackingPage = lazyScreen(() => import("./components/TrackingPage"));
const LigaSalesPage = lazyScreen(() => import("./components/LigaSalesPage"));
const PurchasesPage = lazyScreen(() => import("./components/PurchasesPage"));
const ImportsPage = lazyScreen(() => import("./components/ImportsPage"));
const JpImportPage = lazyScreen(() => import("./components/JpImportPage"));
const FinanceiroPage = lazyScreen(() => import("./components/FinanceiroPage"));
const StockPage = lazyScreen(() => import("./components/StockPage"));
const ExpensesPage = lazyScreen(() => import("./components/ExpensesPage"));
const BuyoutPage = lazyScreen(() => import("./components/BuyoutPage"));
const BrowsePage = lazyScreen(() => import("./components/BrowsePage"));
const QuotePage = lazyScreen(() => import("./components/QuotePage"));
const GuiaLigaPage = lazyScreen(() => import("./components/GuiaLigaPage"));
const LigaExportPage = lazyScreen(() => import("./components/LigaExportPage"));
const PromosPage = lazyScreen(() => import("./components/PromosPage"));
const VitrinePage = lazyScreen(() => import("./components/VitrinePage"));
const ArenaPage = lazyScreen(() => import("./components/ArenaPage"));
const ConversasPage = lazyScreen(() => import("./components/ConversasPage"));
const PedidosPage = lazyScreen(() => import("./components/PedidosPage"));
const SyncQueuePage = lazyScreen(() => import("./components/SyncQueuePage"));
const AvaliacoesPage = lazyScreen(() => import("./components/AvaliacoesPage"));
const CofresPage = lazyScreen(() => import("./components/CofresPage"));

const pageMeta: Record<View, { title: string; description: string }> = {
  deals: {
    title: "Ofertas",
    description: "Diferença de preço entre o piso da Liga e o mercado americano.",
  },
  browse: {
    title: "Catálogo",
    description: "Todas as cartas do jogo com preço atual.",
  },
  tracking: {
    title: "Mercado",
    description: "Preço dia a dia e vendas por loja no mercado brasileiro.",
  },
  sealed: {
    title: "Selados",
    description: "Produtos selados: tendência de preço e vendas inferidas.",
  },
  vendas: {
    title: "Vendas",
    description: "O que já vendeu, da mais recente para a mais antiga: receita, custo e lucro de cada item.",
  },
  pedidos: {
    title: "Pedidos",
    // G955: sem subtítulo, para a lista começar acima da dobra num dia cheio.
    description: "",
  },
  conversas: {
    title: "Conversas",
    description: "Pós-venda no WhatsApp: a IA oferece um complemento antes do envio e você aprova cada mensagem.",
  },
  compras: {
    title: "Estoque e Compras",
    description: "Tudo o que você tem e quanto pagou, de todos os jogos: lançar compra, editar item, dar baixa e mover cada item.",
  },
  importar: {
    title: "Importar / Exportar",
    description:
      "Piso em inglês da Liga contra o anúncio ao vivo da TCGplayer, nos dois sentidos: o que trazer dos EUA e o que mandar para lá.",
  },
  importarjp: {
    title: "Importar Japão",
    description: "AR e SAR japonesas da Card Rush contra o piso japonês e português da Liga: o que vale trazer do Japão.",
  },
  financeiro: {
    title: "Financeiro",
    description: "Quanto entrou, quanto veio da Liga e o que sobrou depois das despesas.",
  },
  despesas: {
    title: "Despesas",
    description: "Gastos do negócio: lançamentos do mês e despesas fixas.",
  },
  estoque: {
    title: "Anúncios",
    description: "Preço de venda, vitrine do site e Liga: como cada item está anunciado.",
  },
  orcamento: {
    title: "Orçamento",
    description: "Monte um orçamento de compra para mandar pro cliente.",
  },
  buyout: {
    title: "Buyout",
    description: "Avalie um lote inteiro contra o mercado.",
  },
  ligaexport: {
    title: "Exportar p/ Liga",
    description: "Gera o CSV de importação da LigaMagic a partir do que está à venda em Anúncios.",
  },
  cupons: {
    title: "Cupons",
    description: "Códigos de desconto da vitrine: criar, limitar, pausar e ver quanto cada um rendeu.",
  },
  vitrine: {
    title: "Vitrine",
    description: "Faixa do topo, banner da home e pop-up de saída do site, com datas. Muda sem deploy, em até 1 minuto.",
  },
  arena: {
    title: "Arena Collecta",
    description: "Pontos da loja: membros, torneios com check-in, lançamento de Collectas e X1 entre jogadores.",
  },
  avaliacoes: {
    title: "Avaliações",
    description: "O que os clientes contaram depois de receber o pedido. Responder aparece no site; ocultar só por spam ou ofensa.",
  },
  cofres: {
    title: "Cofres",
    description: "Pedidos pagos que os clientes deixaram guardados na loja, com o prazo e o local de cada cofre.",
  },
  sincronizar: {
    title: "Sincronizar",
    description: "Saídas de estoque fora da Liga que ainda precisam ser acertadas lá.",
  },
  guialiga: {
    title: "Guia da Liga",
    description: "Como mexer na loja da LigaMagic no dia a dia: passo a passo, com prints.",
  },
};

// As telas são tabelas item a item: a largura de leitura de texto espremia as
// colunas e deixava tela vazia dos dois lados.
const pageWidth = "max-w-[1800px]";

export default function App() {
  // Trocar de tela ou de jogo desmonta a tela aberta: com rascunho nela, pergunta antes.
  const [leaving, setLeaving] = useState<{ changes: number; go: () => void } | null>(null);
  const leave = useCallback((go: () => void) => {
    const changes = unsavedCount();
    if (changes > 0) {
      setLeaving({ changes, go });
    } else {
      go();
    }
  }, []);
  const stay = useCallback(() => setLeaving(null), []);
  const [view, setView] = useView(leave);
  const [game, setGameState] = useState<string>(getGame());
  const [games, setGames] = useState<GameInfo[]>([]);
  const [gamesFailed, setGamesFailed] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await getStatus());
      setStatusFailed(false);
    } catch {
      setStatus(null);
      setStatusFailed(true);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
    const id = window.setInterval(refreshStatus, 5000);
    return () => window.clearInterval(id);
  }, [refreshStatus, game]);

  const loadGames = useCallback(async () => {
    try {
      setGames((await getGames()).games);
      setGamesFailed(false);
    } catch {
      setGamesFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadGames();
  }, [loadGames]);

  const activeGame = games.find((g) => g.id === game);
  const dealsEnabled = activeGame ? activeGame.hasDeals : game !== "pokemon";

  const switchGame = useCallback(
    (next: string) => {
      setApiGame(next);
      setGameState(next);
      setStatus(null);
      const params = new URLSearchParams(window.location.search);
      if (next === "onepiece") {
        params.delete("game");
      } else {
        params.set("game", next);
      }
      const q = params.toString();
      window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
    },
    [],
  );

  useEffect(() => {
    if (!dealsEnabled && view === "deals") {
      setView("tracking");
    }
  }, [dealsEnabled, view, setView]);

  const onRefresh = useCallback(async () => {
    await triggerRefresh();
    await refreshStatus();
  }, [refreshStatus]);

  const activeView: View = view === "deals" && !dealsEnabled ? "tracking" : view;
  const { needsToken, keepsDraft, onType, unlock } = useTokenLock(`${game} ${activeView}`);
  const [refused, setRefused] = useState<string | null>(null);
  // Com rascunho na tela, entra sem recarregar a página, e só depois de o servidor aceitar.
  const enter = async () => {
    if (!keepsDraft) {
      window.location.reload();
      return;
    }
    setRefused(null);
    try {
      setStatus(await getStatus());
      setStatusFailed(false);
      unlock();
    } catch (err: unknown) {
      setRefused(
        isUnauthorized(err) || !(err instanceof Error) ? "O servidor não aceitou esse token. Confira e tente de novo." : err.message,
      );
    }
  };
  // Anúncios aberto pelo cadastro: o item novo, ou só o filtro quando o servidor não disse qual é.
  const [published, setPublished] = useState<{ id?: string } | null>(null);
  // Pedido que outra tela pediu para abrir em Pedidos (ex.: "Pedido #N" em Avaliações).
  const [focusOrder, setFocusOrder] = useState<string | null>(null);
  const clearFocus = useCallback(() => setFocusOrder(null), []);
  const openView = (next: View, extra?: ViewParams) => {
    if (next === activeView) {
      setView(next, extra);
      return;
    }
    leave(() => {
      setPublished(null);
      setView(next, extra);
    });
  };
  // Do cadastro direto para Anúncios, no jogo do item e já filtrado no que falta publicar.
  const openOffSite = (itemGame?: string, id?: string) =>
    leave(() => {
      setPublished({ id });
      setView("estoque");
      if (itemGame && itemGame !== game) {
        switchGame(itemGame);
      }
    });
  const changeGame = (next: string) => {
    if (next !== game) {
      leave(() => switchGame(next));
    }
  };
  const orderAlerts = useOrderAlerts(activeView === "pedidos" && !needsToken);
  const syncPending = useSyncPending();
  const lowReviews = useLowReviews();
  const meta = pageMeta[activeView];
  const ViewIcon = iconOf(activeView);
  const scopeBadge = (
    <span className="pill pill-sm bg-panel px-2.5 py-1 font-pixel text-[8px] uppercase text-brand-label">
      {scopeOf(activeView) === "global" ? "Todos os jogos" : brandFor(game).short}
    </span>
  );

  return (
    <SelectionProvider>
      <SidebarProvider>
        <AppSidebar
          game={game}
          games={games}
          onRetryGames={gamesFailed ? loadGames : undefined}
          view={activeView}
          onChangeView={openView}
          onChangeGame={changeGame}
          dealsEnabled={dealsEnabled}
          status={status}
          counts={{
            pedidos: orderAlerts.pending,
            sincronizar: syncPending,
            avaliacoes: lowReviews.count,
          }}
        />
        <SidebarInset>
          <TopBar game={game} status={status} onRefresh={onRefresh} dealsEnabled={dealsEnabled} />
          <div key={game} className="bg-grid flex flex-1 flex-col">
            <main
              key={activeView}
              onInput={onType}
              className={`animate-fade-in mx-auto w-full flex-1 px-4 py-7 sm:px-6 lg:px-8 ${pageWidth}`}
            >
              {orderAlerts.noStock > 0 && activeView !== "pedidos" && (
                <div className="mb-6">
                  <NoStockAlert count={orderAlerts.noStock} action="Ver pedidos" onOpen={() => openView("pedidos")} />
                </div>
              )}
              {orderAlerts.stockWait.length > 0 && activeView !== "pedidos" && (
                <div className="mb-6">
                  <StockWaitAlert orders={orderAlerts.stockWait} action="Ver pedidos" onOpen={() => openView("pedidos")} />
                </div>
              )}
              {orderAlerts.mispaid.length > 0 && activeView !== "pedidos" && (
                <div className="mb-6">
                  <MispaidAlert orders={orderAlerts.mispaid} action="Ver pedidos" onOpen={() => openView("pedidos")} />
                </div>
              )}
              {orderAlerts.extra.length > 0 && activeView !== "pedidos" && (
                <div className="mb-6">
                  <ExtraPaymentAlert payments={orderAlerts.extra} action="Ver pedidos" onOpen={() => openView("pedidos")} />
                </div>
              )}
              {orderAlerts.fresh > 0 && activeView !== "pedidos" && (
                <NewOrdersBanner count={orderAlerts.fresh} onOpen={() => openView("pedidos")} />
              )}

              <PageHeader title={meta.title} description={meta.description} icon={ViewIcon} badge={scopeBadge} />

              {needsToken && (
                <div className="mt-6">
                  <TokenCard
                    onSaved={enter}
                    note={keepsDraft ? "O que você digitou está guardado e volta quando você entrar." : undefined}
                    failed={refused}
                  />
                </div>
              )}
              <ScreenBoundary hidden={needsToken}>
                {needsToken && !keepsDraft ? null : activeView === "buyout" ? (
                  <div className="mt-6">
                    <BuyoutPage />
                  </div>
                ) : activeView === "browse" ? (
                  <div className="mt-6">
                    <BrowsePage />
                  </div>
                ) : activeView === "tracking" ? (
                  <div className="mt-6">
                    <TrackingPage key="singles" mode="singles" />
                  </div>
                ) : activeView === "sealed" ? (
                  <div className="mt-6">
                    <TrackingPage key="sealed" mode="sealed" />
                  </div>
                ) : activeView === "vendas" ? (
                  <div className="mt-6">
                    <LigaSalesPage />
                  </div>
                ) : activeView === "pedidos" ? (
                  <div className="mt-6">
                    <PedidosPage alerts={orderAlerts} focus={focusOrder} onFocused={clearFocus} />
                  </div>
                ) : activeView === "conversas" ? (
                  <div className="mt-6">
                    <ConversasPage onOpenOrder={() => openView("pedidos")} />
                  </div>
                ) : activeView === "compras" ? (
                  <div className="mt-6">
                    <PurchasesPage
                      onPublish={openOffSite}
                      onOpenOrder={(id) => {
                        if (id) {
                          setFocusOrder(id);
                        }
                        openView("pedidos");
                      }}
                    />
                  </div>
                ) : activeView === "importar" ? (
                  <div className="mt-6">
                    <ImportsPage />
                  </div>
                ) : activeView === "importarjp" ? (
                  <div className="mt-6">
                    <JpImportPage />
                  </div>
                ) : activeView === "financeiro" ? (
                  <div className="mt-6">
                    <FinanceiroPage
                      onOpenNoCost={() => openView("compras", { [NO_COST_PARAM]: NO_COST_SOLD })}
                    />
                  </div>
                ) : activeView === "despesas" ? (
                  <div className="mt-6">
                    <ExpensesPage />
                  </div>
                ) : activeView === "estoque" ? (
                  <div className="mt-6">
                    <StockPage published={published} />
                  </div>
                ) : activeView === "orcamento" ? (
                  <div className="mt-6">
                    <QuotePage />
                  </div>
                ) : activeView === "ligaexport" ? (
                  <div className="mt-6">
                    <LigaExportPage />
                  </div>
                ) : activeView === "cupons" ? (
                  <div className="mt-6">
                    <PromosPage />
                  </div>
                ) : activeView === "vitrine" ? (
                  <div className="mt-6">
                    <VitrinePage />
                  </div>
                ) : activeView === "arena" ? (
                  <div className="mt-6">
                    <ArenaPage />
                  </div>
                ) : activeView === "avaliacoes" ? (
                  <div className="mt-6">
                    <AvaliacoesPage
                      onSeen={lowReviews.refresh}
                      onOpenOrder={(id) => {
                        setFocusOrder(id);
                        openView("pedidos");
                      }}
                    />
                  </div>
                ) : activeView === "cofres" ? (
                  <div className="mt-6">
                    <CofresPage />
                  </div>
                ) : activeView === "sincronizar" ? (
                  <div className="mt-6">
                    <SyncQueuePage />
                  </div>
                ) : activeView === "guialiga" ? (
                  <div className="mt-6">
                    <GuiaLigaPage />
                  </div>
                ) : (
                  <DealsPage
                    game={game}
                    status={status}
                    onRetryStatus={statusFailed ? refreshStatus : undefined}
                    hasMyP={activeGame?.hasMyP ?? false}
                  />
                )}
              </ScreenBoundary>
            </main>
            <Footer view={activeView} game={game} hasDeals={dealsEnabled} />
          </div>
        </SidebarInset>
        <SelectionTray />
      </SidebarProvider>
      {leaving && (
        <ConfirmDialog
          title={unsavedLabel(leaving.changes)}
          confirm="Sair sem salvar"
          cancel="Ficar aqui"
          stayFirst
          onCancel={stay}
          onConfirm={() => {
            setLeaving(null);
            leaving.go();
          }}
        >
          <p>Se você sair de {meta.title} agora, o que mudou se perde.</p>
        </ConfirmDialog>
      )}
    </SelectionProvider>
  );
}

// Senha do painel vencida. Se a pessoa já mexeu na tela aberta, a tela fica montada por
// baixo do pedido de token, com o rascunho; senão, entrar recarrega a página. Trocar de
// tela com o token vencido abre uma tela que não leu nada: essa também recarrega.
function useTokenLock(screen: string) {
  const [lockedOn, setLockedOn] = useState<string | null>(null);
  const open = useRef(screen);
  const typedOn = useRef("");
  useEffect(() => {
    open.current = screen;
    typedOn.current = "";
    setLockedOn((locked) => (locked === null || locked === screen ? locked : ""));
  }, [screen]);

  useEffect(() => {
    const onHit = () => {
      const draft = unsavedCount() > 0 || typedOn.current === open.current;
      setLockedOn((locked) => locked ?? (draft ? open.current : ""));
    };
    window.addEventListener(unauthorizedEvent, onHit);
    return () => window.removeEventListener(unauthorizedEvent, onHit);
  }, []);

  const unlock = useCallback(() => {
    setLockedOn(null);
    window.dispatchEvent(new Event(authorizedEvent));
  }, []);
  const onType = useCallback(() => {
    typedOn.current = open.current;
  }, []);

  return { needsToken: lockedOn !== null, keepsDraft: lockedOn === screen, onType, unlock };
}

const legacyViews: Record<string, { view: View; jogo?: string }> = {
  portfolio: { view: "compras" },
  allportfolio: { view: "compras" },
  acessorios: { view: "compras", jogo: "acessorios" },
};

function readView(): View {
  const params = new URLSearchParams(window.location.search);
  const value = params.get("tab") ?? "";
  const legacy = legacyViews[value];
  if (legacy) {
    params.set("tab", legacy.view);
    if (legacy.jogo) {
      params.set("jogo", legacy.jogo);
    }
    window.history.replaceState(null, "", `?${params.toString()}`);
    return legacy.view;
  }
  return isView(value) ? value : "deals";
}

type ViewParams = Record<string, string>;

function useView(leave: (go: () => void) => void): [View, (v: View, extra?: ViewParams) => void] {
  const [view, setViewState] = useState<View>(readView);

  // extra entra no endereço da tela nova, para ela abrir já num filtro (G1358).
  const setView = useCallback((next: View, extra?: ViewParams) => {
    const query = viewQuery(window.location.search, next, extra);
    window.history.pushState(null, "", query ? `?${query}` : window.location.pathname);
    setViewState(next);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = readView();
      if (unsavedCount() === 0) {
        setViewState(next);
        return;
      }
      // O navegador já trocou o endereço: volta para o da tela que continua aberta.
      window.history.pushState(null, "", unsavedAddress());
      leave(() => setView(next));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [leave, setView]);

  return [view, setView];
}

function NewOrdersBanner({ count, onOpen }: { count: number; onOpen: () => void }) {
  const plural = count > 1;
  return (
    <div className="sticker sticker-sm mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-panel px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-outline bg-brand text-white">
          <Truck className="h-[18px] w-[18px]" />
        </span>
        <div>
          <div className="font-display text-base font-extrabold text-fg">
            {count} {plural ? "pedidos pagos novos" : "pedido pago novo"} no site
          </div>
          <p className="text-xs text-slate-400">{plural ? "Estão esperando" : "Está esperando"} envio ou retirada.</p>
        </div>
      </div>
      <Button variant="primary" size="sm" onClick={onOpen}>
        Ver pedidos
      </Button>
    </div>
  );
}

// De onde vêm os preços só interessa nas telas de mercado.
const MARKET_VIEWS: View[] = ["deals", "browse", "tracking"];

function Footer({ view, game, hasDeals }: { view: View; game: string; hasDeals: boolean }) {
  if (!MARKET_VIEWS.includes(view) && (hasDeals || view !== "sealed")) {
    return null;
  }
  const liga = ligaLabels[game] ?? "Liga";
  return (
    <footer
      className={`mx-auto w-full border-t-[3px] border-outline px-4 py-5 text-xs text-slate-500 sm:px-6 lg:px-8 ${pageWidth}`}
    >
      {hasDeals ? (
        <>
          A margem é a diferença bruta de preço já convertida pelo câmbio (menor anúncio atual na TCGplayer vs menor
          preço na {liga}). Não desconta taxas da TCGplayer nem frete. Ofertas de valor alto usam preço ao vivo da
          TCGplayer e são verificadas contra vendedores atuais da {liga}. Catálogo via TCGCSV; preços ao vivo via
          TCGplayer; preços do Brasil via {liga}.
        </>
      ) : (
        <>
          Dados do mercado brasileiro via {liga}. Os preços são o piso atual por loja; preços e quantidades são
          decodificados a cada leitura. As vendas são inferidas pela queda de estoque de um dia para o outro. Sem
          vínculo com a {liga}.
        </>
      )}
    </footer>
  );
}
