package trades

import "time"

// KindAccessory marks a holding that belongs to no game (sleeves, deckboxes,
// playmats…). Those live in a single shared ledger instead of a per-game one.
const KindAccessory = "accessory"

const KindSingle = "single"

type Trade struct {
	ID        string `json:"id"`
	Slug      string `json:"slug,omitempty"`
	Kind      string `json:"kind,omitempty"`
	Number    string `json:"number"`
	Name      string `json:"name"`
	Set       string `json:"set"`
	Variant   string `json:"variant,omitempty"`
	Condition string `json:"condition,omitempty"`
	GTIN      string `json:"gtin,omitempty"`
	Qty       int    `json:"qty"`

	BuyBRL           float64 `json:"buyBRL"`
	ShippingBRL      float64 `json:"shippingBRL"`
	OrderShippingBRL float64 `json:"orderShippingBRL,omitempty"`
	Store            string  `json:"store,omitempty"`
	BuyDate          string  `json:"buyDate,omitempty"`
	Delivered        bool    `json:"delivered,omitempty"`
	// DeliveredAt é a hora em que o lote foi marcado entregue pela primeira
	// vez (lote 177, trava do G578). O servidor grava sozinho: no cadastro já
	// entregue e quando delivered vira true. Desmarcar não apaga e marcar de
	// novo não troca a data. Lote entregue antes deste campo fica sem a data
	// e conta como antigo para o cupom de novidades.
	DeliveredAt time.Time `json:"deliveredAt,omitzero"`
	// DeliveredUndated marca um lote desmarcado que tinha sido entregue antes
	// do campo DeliveredAt existir. Assim, marcado de novo, ele segue sem
	// data e continua antigo. Só o servidor escreve.
	DeliveredUndated bool `json:"deliveredUndated,omitempty"`

	// PurchaseID links this item to the buy order it came in, kept in the shared
	// purchases ledger. Empty means the item was logged on its own, which is how
	// every holding created before orders existed reads.
	PurchaseID string `json:"purchaseID,omitempty"`

	RefUSD    float64 `json:"refUSD,omitempty"`
	ManualBRL float64 `json:"manualBRL,omitempty"`

	AskBRL   float64  `json:"askBRL,omitempty"`   // per-unit asking price for the public storefront
	Listed   bool     `json:"listed,omitempty"`   // show this holding on the public storefront
	ImageURL string   `json:"imageURL,omitempty"` // custom image URL for products without TCG art (e.g. sealed)
	Featured bool     `json:"featured,omitempty"`
	Photos   []string `json:"photos,omitempty"`

	CardBRL   float64 `json:"cardBRL,omitempty"`
	ShipsFrom string  `json:"shipsFrom,omitempty"`

	// LigaListed records that this holding was registered on the LigaMagic store.
	// LigaQty and LigaPriceBRL keep what was actually sent there, so the Estoque
	// tab can tell "registered and in sync" from "registered but the ledger moved
	// since" — reimporting blindly is unsafe because Liga's import sums quantities.
	LigaListed   bool      `json:"ligaListed,omitempty"`
	LigaQty      int       `json:"ligaQty,omitempty"`
	LigaPriceBRL float64   `json:"ligaPriceBRL,omitempty"`
	LigaAt       time.Time `json:"ligaAt,omitempty"`

	Status string `json:"status"` // "holding" | "sold"

	SellPrice    float64 `json:"sellPrice,omitempty"`
	SellCurrency string  `json:"sellCurrency,omitempty"` // "BRL" | "USD"
	SellDate     string  `json:"sellDate,omitempty"`
	Buyer        string  `json:"buyer,omitempty"`
	Channel      string  `json:"channel,omitempty"`
	WriteOff     string  `json:"writeOff,omitempty"`
	SemLastro    bool    `json:"semLastro,omitempty"`
	SplitFrom    string  `json:"splitFrom,omitempty"`

	Notes     string    `json:"notes,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// SiteChangedAt é a última vez que mudou algo deste lote que aparece no
	// site (G1024): preço, à venda, quantidade, venda, desfazer, juntar, abrir
	// embalagem, foto, nome e o resto de siteView. UpdatedAt muda também com a
	// Liga e as notas, e por isso não serve ao sitemap. Só o servidor grava.
	// Lote antigo fica vazio até a próxima mudança: não há preenchimento.
	SiteChangedAt time.Time `json:"siteChangedAt,omitzero"`
	// FormerSlugs são os slugs públicos que o lote já teve: virar acessório
	// (G1035) ou trocar de jogo (G1241) troca o jogo do slug, e ao juntar lotes o
	// que fica guarda os slugs dos que somem (G1241). O site leva a URL antiga à
	// nova. Só o servidor grava.
	FormerSlugs []string `json:"formerSlugs,omitempty"`
}

type TradeView struct {
	Trade
	CostBRL     float64 `json:"costBRL"`
	MarketUSD   float64 `json:"marketUSD"`
	MarketKnown bool    `json:"marketKnown"`
	TCGURL      string  `json:"tcgUrl,omitempty"`
	ValueBRL    float64 `json:"valueBRL"`
	ProfitBRL   float64 `json:"profitBRL"`
	MarginPct   float64 `json:"marginPct"`
	Realized    bool    `json:"realized"`
}

type Summary struct {
	TargetPct float64 `json:"targetPct"`
	FXRate    float64 `json:"fxRate"`

	Holdings      int     `json:"holdings"`
	InvestedBRL   float64 `json:"investedBRL"`
	MarketBRL     float64 `json:"marketBRL"`
	UnrealizedBRL float64 `json:"unrealizedBRL"`

	Sold          int     `json:"sold"`
	CostOfSoldBRL float64 `json:"costOfSoldBRL"`
	ProceedsBRL   float64 `json:"proceedsBRL"`
	RealizedBRL   float64 `json:"realizedBRL"`

	TotalPnLBRL float64 `json:"totalPnLBRL"`
}

type PortfolioResponse struct {
	TargetPct float64     `json:"targetPct"`
	FXRate    float64     `json:"fxRate"`
	Summary   Summary     `json:"summary"`
	Trades    []TradeView `json:"trades"`
}
