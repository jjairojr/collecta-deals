package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/adtestq"
)

const (
	adTextMax     = 400
	adTitleMax    = 40
	adHookMax     = 40
	adStatusSince = 14 * 24 * time.Hour
)

var adStatusLabel = map[string]string{
	adtestq.StatusPending:  "esperando o dono",
	adtestq.StatusApproved: "aprovado, sobe na próxima rodada",
	adtestq.StatusRejected: "rejeitado",
	adtestq.StatusRunning:  "no ar",
	adtestq.StatusDone:     "terminado",
	adtestq.StatusFailed:   "falhou",
}

func (a *app) addAdTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "propor_teste",
		Description: "Só para o Social Collecta. Propõe um teste de anúncio no Meta (Instagram e Facebook) com 2 a 5 criativos diferentes, para o dono aprovar pelo chat do CEO Collecta (a saída traz o código; a frase dele precisa ter o valor) ou, com o chat desligado, pelo celular. Depois da aprovação, o teste sobe sozinho com a verba total aprovada e para na data de fim; os criativos que perdem são pausados sozinhos, nunca antes do piso do corte (padrão R$ 50 gastos; em teste de checkout, julgado sempre por checkout iniciado). Até R$ 450 por teste e teto de R$ 900 por semana (segunda a domingo) somando vendas, seguidores e remarketing (mensagens tem verba à parte: R$ 250 por semana e R$ 1.000 por mês). Com consolidado (só vendas), a verba é de uma semana da campanha consolidada: até R$ 900, vai até domingo 23h59 e continua o mesmo conjunto da semana anterior (anúncios ativos e aprendizado mantidos, criativos novos somados até 20 ativos); a verba da semana que vem (semana=proxima) conta no teto da semana que vem.",
	}, a.toolProposeAdTest)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "conferir_teste",
		Description: "Só leitura: confere um teste de anúncio com os mesmos campos da propor_teste (criativos, links, verba, sobra e lote) e devolve objetivo, público, evento, link final de cada criativo, verba, dias e se subiria pelo lote agora. Não cria, não aprova, não sobe e não avisa ninguém.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, a.toolCheckAdTest)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "testes_anuncio",
		Description: "Para o Social, o Estrategista e o Tráfego. Só leitura: os testes de anúncio dos últimos 14 dias, a situação de cada um, cada anúncio com seu número de criativo, gasto e resultado, o que foi pausado e por quê, pausas pedidas, criativos esperando subir, o resumo com o vencedor dos que terminaram, a soma por produto (página do site) nos testes de vendas, a semana e o teste anterior da campanha consolidada, e a verba que ainda cabe na semana.",
	}, a.toolAdTests)
}

type adCreativeInput struct {
	Arquivo string `json:"arquivo,omitempty" jsonschema:"caminho completo do vídeo (.mp4 gerado pelo criar_peca, que tem a prévia ao lado) ou da imagem (.png ou .jpg); vazio quando usar post"`
	Post    string `json:"post,omitempty" jsonschema:"no lugar de arquivo: um post, reel ou carrossel que já está no @tcgcollecta, pelo link (https://www.instagram.com/p/... ou /reel/...) ou pelo id da mídia. O anúncio usa a legenda do post, então deixe texto e titulo vazios. Story não vale. Se o Meta não deixar impulsionar (ex.: música com licença), a ferramenta recusa e diz o motivo"`
	Texto   string `json:"texto,omitempty" jsonschema:"texto principal do anúncio, até 400 letras, sem travessão, com os preços do site; obrigatório com arquivo, vazio com post"`
	Titulo  string `json:"titulo,omitempty" jsonschema:"título curto, até 40 letras (aparece embaixo da imagem no Facebook)"`
	Gancho  string `json:"gancho" jsonschema:"o que este criativo testa, até 40 letras (ex.: preço no Pix, contagem, carta rara). Também é o fim do nome do anúncio no Meta (<código do teste> <nº> <gancho>): para ler por anúncio, use aqui o nome dele (ex.: A01-COMPLETO)"`
	Link    string `json:"link,omitempty" jsonschema:"só em vendas, opcional: página do site deste criativo (ex.: a caixa do Gem Pack Vol.2); sem ele, vale o link do teste. Do link ficam só ?kit= e ?utm_content= (letras, números, . _ -, até 64; ex.: utm_content=A01-COMPLETO)"`
}

type proposeInput struct {
	Objetivo   string            `json:"objetivo" jsonschema:"seguidores (leva para o perfil do Instagram), vendas (otimiza compra no site) ou mensagens (abre conversa no WhatsApp da loja e otimiza conversas iniciadas; ex.: A Collecta compra cartas). mensagens exige o WhatsApp da loja ligado à Página do Facebook"`
	Publico    string            `json:"publico" jsonschema:"goiania (30 km da loja, sem interesse), brasil (Brasil, interesse em Pokémon, One Piece ou card game), remarketing (Brasil, só quem visitou o site, pôs no carrinho ou interagiu com o @tcgcollecta, sem quem já comprou; exige META_PUBLICO_REMARKETING), semelhante (Brasil, público semelhante aos clientes da loja, sem quem já comprou; exige META_PUBLICO_SEMELHANTE) clientes (só quem já comprou na loja; exige META_PUBLICO_COMPRADORES) ou aberto (Brasil inteiro, sem interesse, com o público Advantage+ do Meta ligado: o Meta escolhe quem vê). Sem o id no anuncios.env, a ferramenta recusa e nada é criado. Em todos: 18 a 65 anos, todos os gêneros, só Facebook e Instagram (feed, stories e reels), sem Audience Network e sem Messenger"`
	Link       string            `json:"link,omitempty" jsonschema:"só em vendas: página do site para onde o anúncio leva (https://www.collectatcg.com.br/...)"`
	Evento     string            `json:"evento,omitempty" jsonschema:"só em vendas, opcional: o que o Meta otimiza: compra (padrão), checkout (início do checkout) ou carrinho (adição ao carrinho). Com checkout ou carrinho, o resumo continua mostrando as compras e o custo por compra"`
	Criativos  []adCreativeInput `json:"criativos" jsonschema:"de 2 a 5 criativos, cada um com um gancho diferente"`
	VerbaReais int               `json:"verba_reais" jsonschema:"verba total do teste em reais, de 30 a 450, dentro do que cabe na semana"`
	Dias       int               `json:"dias" jsonschema:"duração, de 3 a 7 dias"`
	Motivo     string            `json:"motivo" jsonschema:"uma linha para o dono decidir: o que o teste quer descobrir"`
	// Corte automático (Jairo, 10/12/2026).
	CorteMinimoReais int   `json:"corte_minimo_reais,omitempty" jsonschema:"opcional: piso do corte automático em reais, de 15 a 150 (padrão 50). Nenhum anúncio é pausado pelo desempenho antes de gastar isso. Passado o piso, sai quem está sem resultado (em teste de checkout: sem checkout iniciado) ou custa mais que o dobro do melhor que também passou do piso; ficam sempre 2 ativos"`
	CortePorAnuncio  *bool `json:"corte_por_anuncio,omitempty" jsonschema:"opcional, padrão true: false desliga o corte automático por anúncio e deixa o Meta distribuir a verba dentro do conjunto. A pausa manual do Tráfego continua valendo"`
	// Campanha consolidada (Jairo, 10/12/2026).
	Consolidado bool   `json:"consolidado,omitempty" jsonschema:"opcional, só vendas: verba de uma semana da campanha consolidada (1 campanha e 1 conjunto que continuam de semana em semana). Vai do início até o fim da semana (domingo 23h59), então dias é ignorado; até R$ 900; de 1 a 5 criativos novos, que se somam aos anúncios ativos da semana anterior (até 20 ativos). Se houver um consolidado no ar, continua o mesmo conjunto (verba somada, data estendida, anúncios e aprendizado mantidos); senão cria a campanha, e aí precisa de pelo menos 2 criativos"`
	Semana      string `json:"semana,omitempty" jsonschema:"só com consolidado: esta (padrão) ou proxima. A verba da semana que vem conta no teto da semana que vem e continua o conjunto a partir de 1 hora antes de ela começar; sem ela aprovada, o conjunto para no fim da semana"`
}

// proposedCreative é o que cada criativo vai testar e para onde leva.
type proposedCreative struct {
	Gancho string `json:"gancho"`
	Tipo   string `json:"tipo"`
	Link   string `json:"link"`
}

type proposeOutput struct {
	ID string `json:"id,omitempty"`
	// Só na conferir_teste. SoConferido: nada foi criado; SubiriaPeloLote diz se o
	// lote da semana aprovaria este teste agora, e ForaDoLote por que não.
	SoConferido     bool               `json:"so_conferido,omitempty"`
	SubiriaPeloLote *bool              `json:"subiria_pelo_lote,omitempty"`
	ForaDoLote      string             `json:"fora_do_lote,omitempty"`
	Objetivo        string             `json:"objetivo"`
	Publico         string             `json:"publico"`
	Evento          string             `json:"evento,omitempty"`
	Link            string             `json:"link,omitempty"`
	Criativos       []proposedCreative `json:"criativos"`
	Corte           string             `json:"corte"`
	Consolidada     string             `json:"consolidada,omitempty"`

	Codigo      string `json:"codigo,omitempty"`
	PeloLote    bool   `json:"aprovado_pelo_lote,omitempty"`
	Verba       string `json:"verba"`
	SobraSemana string `json:"sobra_na_semana"`
	Proximo     string `json:"proximo"`
}

func reais(cents int64) string {
	return fmt.Sprintf("R$ %d,%02d", cents/100, cents%100)
}

// proposed é a parte da saída que repete o teste como o painel vai receber.
func (a *app) proposed(t adtestq.Test, left int64) proposeOutput {
	out := proposeOutput{
		Objetivo: t.Objective, Publico: t.Audience, Link: t.Link, Criativos: []proposedCreative{},
		Verba: fmt.Sprintf("%s em %d dias", reais(t.BudgetCents), t.Days), SobraSemana: reais(left),
		Corte: cutLabel(t), Consolidada: consolidatedLabel(t),
	}
	dest := t.Link
	switch t.Objective {
	case "vendas":
		out.Evento = cmp.Or(t.Event, "compra")
	case "mensagens":
		dest = "WhatsApp da loja"
	default:
		dest = "perfil do Instagram"
	}
	for _, c := range t.Creatives {
		out.Criativos = append(out.Criativos, proposedCreative{Gancho: c.Hook, Tipo: c.Kind, Link: cmp.Or(c.Link, dest)})
	}
	return out
}

func (a *app) toolProposeAdTest(ctx context.Context, _ *mcp.CallToolRequest, in proposeInput) (*mcp.CallToolResult, proposeOutput, error) {
	return a.proposeAdTest(ctx, in, false)
}

// toolCheckAdTest é uma ferramenta à parte, e não um campo da propor_teste: numa
// sessão com a descrição velha ela não existe, em vez de um campo cortado no
// caminho virar proposta de verdade.
func (a *app) toolCheckAdTest(ctx context.Context, _ *mcp.CallToolRequest, in proposeInput) (*mcp.CallToolResult, proposeOutput, error) {
	return a.proposeAdTest(ctx, in, true)
}

// proposeAdTest confere a proposta inteira; com checkOnly, para antes de criar.
func (a *app) proposeAdTest(ctx context.Context, in proposeInput, checkOnly bool) (*mcp.CallToolResult, proposeOutput, error) {
	t := adtestq.Test{
		Objective:   strings.ToLower(strings.TrimSpace(in.Objetivo)),
		Audience:    strings.ToLower(strings.TrimSpace(in.Publico)),
		BudgetCents: int64(in.VerbaReais) * 100,
		Days:        in.Dias,
		Note:        cleanLine(in.Motivo),
	}
	if in.CorteMinimoReais != 0 {
		t.CutFloorCents = int64(in.CorteMinimoReais) * 100
	}
	if in.CortePorAnuncio != nil && !*in.CortePorAnuncio {
		t.NoAdCut = true
	}
	if in.Consolidado {
		if err := a.consolidatedWeek(&t, in.Semana); err != nil {
			return nil, proposeOutput{}, err
		}
	} else if strings.TrimSpace(in.Semana) != "" {
		return nil, proposeOutput{}, errors.New("semana só existe com consolidado")
	}
	maxBudget, minCreatives := int64(adtestq.MaxBudgetCents), adtestq.MinCreatives
	if t.Consolidated {
		maxBudget, minCreatives = adtestq.MaxConsolidatedBudgetCents, 1
	}
	switch {
	case t.Objective != "seguidores" && t.Objective != "vendas" && t.Objective != "mensagens":
		return nil, proposeOutput{}, fmt.Errorf("objetivo %q não existe: seguidores, vendas ou mensagens", in.Objetivo)
	case audienceLabel[t.Audience] == "":
		return nil, proposeOutput{}, fmt.Errorf("publico %q não existe: goiania, brasil, remarketing, semelhante, clientes ou aberto", in.Publico)
	case t.Consolidated && t.Objective != "vendas":
		return nil, proposeOutput{}, errors.New("consolidado só existe em vendas")
	case t.BudgetCents < adtestq.MinBudgetCents || t.BudgetCents > maxBudget:
		return nil, proposeOutput{}, fmt.Errorf("verba_reais vai de %d a %d", adtestq.MinBudgetCents/100, maxBudget/100)
	case !t.Consolidated && (t.Days < adtestq.MinDays || t.Days > adtestq.MaxDays):
		return nil, proposeOutput{}, fmt.Errorf("dias vai de %d a %d", adtestq.MinDays, adtestq.MaxDays)
	case len(in.Criativos) < minCreatives || len(in.Criativos) > adtestq.MaxCreatives:
		return nil, proposeOutput{}, fmt.Errorf("de %d a %d criativos", minCreatives, adtestq.MaxCreatives)
	case t.Note == "":
		return nil, proposeOutput{}, errors.New("motivo vazio")
	case t.CutFloorCents != 0 && (t.CutFloorCents < adtestq.MinCutFloorCents || t.CutFloorCents > adtestq.MaxCutFloorCents):
		return nil, proposeOutput{}, fmt.Errorf("corte_minimo_reais vai de %d a %d", adtestq.MinCutFloorCents/100, adtestq.MaxCutFloorCents/100)
	}
	if ev := strings.ToLower(strings.TrimSpace(in.Evento)); ev != "" {
		switch {
		case t.Objective != "vendas":
			return nil, proposeOutput{}, errors.New("evento só existe em vendas")
		case !adtestq.SalesEvents[ev]:
			return nil, proposeOutput{}, fmt.Errorf("evento %q não existe: compra, checkout ou carrinho", in.Evento)
		}
		if ev != "compra" {
			t.Event = ev
		}
	}
	if err := a.audienceReady(t.Audience); err != nil {
		return nil, proposeOutput{}, err
	}
	creativeLinks := make([]string, len(in.Criativos))
	if t.Objective == "vendas" {
		link, err := a.checkedSiteLink(ctx, in.Link)
		if err != nil {
			return nil, proposeOutput{}, err
		}
		t.Link = link
		for i, c := range in.Criativos {
			if strings.TrimSpace(c.Link) == "" {
				continue
			}
			if creativeLinks[i], err = a.checkedSiteLink(ctx, c.Link); err != nil {
				return nil, proposeOutput{}, fmt.Errorf("criativo %d: %v", i+1, err)
			}
		}
	} else {
		for i, c := range in.Criativos {
			if strings.TrimSpace(c.Link) != "" {
				return nil, proposeOutput{}, fmt.Errorf("criativo %d: link por criativo só existe em vendas", i+1)
			}
		}
	}
	left, err := a.adBudgetCheck(ctx, t)
	if err != nil {
		return nil, proposeOutput{}, err
	}
	stage := filepath.Join(a.cfg.DataDir, "anuncios", randomID())
	if checkOnly {
		// As cópias da conferência ficam numa pasta temporária, apagada no fim.
		tmp, err := os.MkdirTemp("", "collecta-conferir-")
		if err != nil {
			return nil, proposeOutput{}, err
		}
		defer os.RemoveAll(tmp)
		stage = tmp
	}
	creatives, err := a.stageCreatives(ctx, stage, in.Criativos)
	if err != nil {
		_ = os.RemoveAll(stage)
		return nil, proposeOutput{}, err
	}
	for i := range creatives {
		creatives[i].Link = creativeLinks[i]
	}
	t.Creatives = creatives
	if checkOnly {
		out, err := a.checkedAdTest(ctx, t, left)
		return nil, out, err
	}
	var created adtestq.Test
	if err := a.call(ctx, http.MethodPost, "/api/adtests", t, &created); err != nil {
		_ = os.RemoveAll(stage)
		return nil, proposeOutput{}, err
	}
	a.adLog(fmt.Sprintf("proposto %s %s %s %s %d dias %d criativos", created.ID, t.Objective, t.Audience, reais(t.BudgetCents), t.Days, len(creatives)))
	if _, chat := a.chatApprovers(); chat {
		ticket := a.ticketForAd(created, left)
		if err := a.saveTicket(ticket); err != nil {
			return nil, proposeOutput{}, fmt.Errorf("teste %s criado, mas não guardei o código de aprovação: %v", created.ID, err)
		}
		code := codeOf(created.ID)
		out := a.proposed(t, left)
		out.ID, out.Codigo = created.ID, code
		out.Proximo = "o Jairo decide pelo chat do CEO Collecta, nada vai ao celular, e a frase dele precisa ter o valor. Leve na hora o código " + code + ", a verba e os dias a quem mostra ao Jairo (o CEO Collecta, direto ou pela sua coordenação). Anote o id e o código na seção Meta Ads do seu arquivo do dia e acompanhe com testes_anuncio."
		byLote, why, err := a.approveByLote(ctx, created, &ticket, left)
		if err != nil {
			return nil, proposeOutput{}, fmt.Errorf("teste %s criado com o código %s, mas o lote da semana falhou: %v", created.ID, code, err)
		}
		if byLote {
			out.PeloLote = true
			out.Proximo = "aprovado pelo lote da semana, sem código: sobe na próxima rodada dos anúncios. Avise a Coordenação Tráfego Collecta (id, verba e dias), que avisa o CEO Collecta; anote na seção Meta Ads do seu arquivo do dia e acompanhe com testes_anuncio."
		} else if why != "" {
			out.Proximo = "fora do lote da semana (" + why + "), então pede código: " + out.Proximo
		}
		return nil, out, nil
	}
	if err := a.askAdApproval(ctx, created, left); err != nil {
		return nil, proposeOutput{}, fmt.Errorf("teste %s criado, mas o aviso não chegou ao dono: %v", created.ID, err)
	}
	out := a.proposed(t, left)
	out.ID = created.ID
	out.Proximo = "o dono decide pelo celular. Anote o id na seção Meta Ads do seu arquivo do dia e acompanhe com testes_anuncio."
	return nil, out, nil
}

// checkedAdTest termina a conferência: a mesma regra do painel e a mesma do lote, só
// com leitura.
func (a *app) checkedAdTest(ctx context.Context, t adtestq.Test, left int64) (proposeOutput, error) {
	if !adtestq.Valid(t) {
		return proposeOutput{}, adtestq.ErrInvalidInput
	}
	out := a.proposed(t, left)
	out.SoConferido = true
	fits := false
	if _, chat := a.chatApprovers(); !chat {
		out.ForaDoLote = "a aprovação pelo chat está desligada"
	} else {
		v, err := a.loteVerdict(ctx, t)
		if err != nil {
			return proposeOutput{}, err
		}
		fits, out.ForaDoLote = v.fits(), v.why
		if v.lote == nil {
			out.ForaDoLote = "não há lote valendo hoje"
		}
	}
	out.SubiriaPeloLote = &fits
	out.Proximo = "só conferido: nada foi criado, aprovado nem subiu. A sobra e o lote podem mudar até a proposta de verdade; para propor, use propor_teste."
	return out, nil
}

// checkSitePage confirms an ad link opens a real page of the store (not a 404),
// so an ad never sends people to a page that does not exist. Tests replace it.
var checkSitePage = func(ctx context.Context, client *http.Client, link string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Collecta/1.0")
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("não consegui abrir %s: %v", link, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("a página %s respondeu %d: confira o endereço do produto", link, resp.StatusCode)
	}
	return nil
}

// checkedSiteLink normalizes a link to the store's site and checks the page exists.
func (a *app) checkedSiteLink(ctx context.Context, raw string) (string, error) {
	link, err := siteLink(raw)
	if err != nil {
		return "", err
	}
	if err := checkSitePage(ctx, a.client, link); err != nil {
		return "", err
	}
	return link, nil
}

// kitParam é o mesmo formato que a página aceita (storefront/lib/stock.ts).
var kitParam = regexp.MustCompile(`^[1-9][0-9]{0,2}$`)

// utmContentParam aceita só letras, números, ponto, hífen e sublinhado (nada a
// escapar no link), até 64.
var utmContentParam = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

func siteLink(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || (u.Host != siteHost && u.Host != strings.TrimPrefix(siteHost, "www.")) {
		return "", fmt.Errorf("link %q precisa ser uma página de https://%s", raw, siteHost)
	}
	u.Host = siteHost
	// Só o kit (?kit=10 abre a página com o kit escolhido) e o utm_content (o nome do
	// anúncio, ex.: A01-COMPLETO, para ler o resultado por anúncio; CEO Collecta,
	// 13/12/2026) ficam no link; o resto, como os outros utm e o fbclid, sai.
	q := u.Query()
	u.RawQuery = ""
	var keep []string
	if kit := q.Get("kit"); kitParam.MatchString(kit) {
		keep = append(keep, "kit="+kit)
	}
	if c := q.Get("utm_content"); utmContentParam.MatchString(c) {
		keep = append(keep, "utm_content="+c)
	}
	u.RawQuery = strings.Join(keep, "&")
	u.Fragment = ""
	return u.String(), nil
}

// adBudgetLeft is what a new test of this objective can still spend: mensagens
// (compra de cartas) has its own budget on the dashboard, apart from sales.
// adBudgetCheck confere se a verba do teste cabe e diz quanto sobra na semana
// de agora depois dele. Um teste comum de vendas ou seguidores reparte a verba
// por dia a partir de agora, cada dia na sua semana (CEO Collecta, 13/12/2026),
// e precisa caber em cada semana que cobre; mensagens e a consolidada, como antes.
func (a *app) adBudgetCheck(ctx context.Context, t adtestq.Test) (int64, error) {
	if t.Objective == "mensagens" || t.Consolidated {
		available, err := a.adBudgetLeftFor(ctx, t)
		if err != nil {
			return 0, err
		}
		if t.BudgetCents > available {
			pool := "na semana"
			if t.Objective == "mensagens" {
				pool = "na verba de compra de cartas (R$ 250 por semana e R$ 1.000 por mês)"
			}
			return 0, fmt.Errorf("cabem só %s %s: proponha um teste menor ou espere", reais(available), pool)
		}
		return available - t.BudgetCents, nil
	}
	now := a.now()
	thisWeek := adtestq.WeekOf(now)
	var left int64
	for _, sh := range adtestq.WeekShares(t.BudgetCents, now, t.Days) {
		var available int64
		var err error
		if sh.Week == thisWeek {
			available, err = a.adBudgetLeft(ctx, t.Objective)
		} else {
			available, err = a.adBudgetLeftFor(ctx, adtestq.Test{Consolidated: true, Week: sh.Week})
		}
		if err != nil {
			return 0, err
		}
		if sh.Cents > available {
			start, _ := adtestq.WeekStart(sh.Week)
			return 0, fmt.Errorf("cabem só %s na semana de %s a %s, e o teste põe %s nela (a verba é repartida por dia, a partir de agora): proponha um teste menor ou espere", reais(available), start.Format("02/01"), start.AddDate(0, 0, 6).Format("02/01"), reais(sh.Cents))
		}
		if sh.Week == thisWeek {
			left = available - sh.Cents
		}
	}
	if left == 0 {
		// O teste não cai nesta semana (não acontece hoje: ele começa agora).
		available, err := a.adBudgetLeft(ctx, t.Objective)
		if err != nil {
			return 0, err
		}
		left = available
	}
	return left, nil
}

// adBudgetLeftFor é a sobra que vale para o teste: a da semana dele, num
// consolidado da semana que vem; senão, a de agora.
func (a *app) adBudgetLeftFor(ctx context.Context, t adtestq.Test) (int64, error) {
	if !t.Consolidated || t.Week == adtestq.WeekOf(a.now()) {
		return a.adBudgetLeft(ctx, t.Objective)
	}
	var list struct {
		WeekAvailableCents int64 `json:"weekAvailableCents"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/adtests?status="+adtestq.StatusRunning+"&week="+url.QueryEscape(t.Week), nil, &list); err != nil {
		return 0, err
	}
	return list.WeekAvailableCents, nil
}

// consolidatedWeek marca o teste como a verba de uma semana da consolidada e
// calcula os dias até o fim dela.
func (a *app) consolidatedWeek(t *adtestq.Test, semana string) error {
	now := a.now()
	week := adtestq.WeekOf(now)
	switch strings.ToLower(strings.TrimSpace(semana)) {
	case "", "esta":
	case "proxima", "próxima":
		start, _ := adtestq.WeekStart(week)
		week = start.AddDate(0, 0, 7).Format(time.DateOnly)
	default:
		return fmt.Errorf("semana %q não existe: esta ou proxima", semana)
	}
	start, _ := adtestq.WeekStart(week)
	from := start
	if from.Before(now) {
		from = now
	}
	t.Consolidated, t.Week = true, week
	t.Days = max(1, int(math.Ceil(adtestq.WeekEnd(week).Sub(from).Hours()/24)))
	return nil
}

// consolidatedLabel diz em uma linha a semana de um consolidado.
func consolidatedLabel(t adtestq.Test) string {
	if !t.Consolidated {
		return ""
	}
	start, _ := adtestq.WeekStart(t.Week)
	return fmt.Sprintf("verba da semana de %s a %s; continua o conjunto consolidado no ar (ou cria a campanha, se não houver)", start.Format("02/01"), start.AddDate(0, 0, 6).Format("02/01"))
}

func (a *app) adBudgetLeft(ctx context.Context, objective string) (int64, error) {
	var list struct {
		AvailableCents         int64 `json:"availableCents"`
		AvailableMessagesCents int64 `json:"availableMessagesCents"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/adtests?status="+adtestq.StatusRunning, nil, &list); err != nil {
		return 0, err
	}
	if objective == "mensagens" {
		return list.AvailableMessagesCents, nil
	}
	return list.AvailableCents, nil
}

func (a *app) stageCreatives(ctx context.Context, stage string, in []adCreativeInput) ([]adtestq.Creative, error) {
	if err := os.MkdirAll(stage, 0o755); err != nil {
		return nil, err
	}
	out := make([]adtestq.Creative, 0, len(in))
	var g *graph
	posts := map[string]int{}
	for i, c := range in {
		text := strings.TrimSpace(c.Texto)
		title := cleanLine(c.Titulo)
		hook := cleanLine(c.Gancho)
		if strings.TrimSpace(c.Post) != "" {
			if err := (textLimit{"gancho", hook, 1, adHookMax}).check(); err != nil {
				return nil, fmt.Errorf("criativo %d: %v", i+1, err)
			}
			if g == nil {
				var err error
				if g, err = a.metaGraph(); err != nil {
					return nil, fmt.Errorf("criativo %d: %v", i+1, err)
				}
			}
			cr, err := a.stagePost(ctx, g, stage, i, c, hook)
			if err != nil {
				return nil, fmt.Errorf("criativo %d: %v", i+1, err)
			}
			if prev, dup := posts[cr.MediaID]; dup {
				return nil, fmt.Errorf("criativo %d: é o mesmo post do criativo %d", i+1, prev)
			}
			posts[cr.MediaID] = i + 1
			out = append(out, cr)
			continue
		}
		limits := []textLimit{{"texto", text, 1, adTextMax}, {"gancho", hook, 1, adHookMax}}
		if title != "" {
			limits = append(limits, textLimit{"titulo", title, 1, adTitleMax})
		}
		for _, l := range limits {
			if err := l.check(); err != nil {
				return nil, fmt.Errorf("criativo %d: %v", i+1, err)
			}
		}
		if !filepath.IsAbs(c.Arquivo) {
			return nil, fmt.Errorf("criativo %d: caminho %q precisa ser completo", i+1, c.Arquivo)
		}
		real, err := filepath.EvalSymlinks(filepath.Clean(c.Arquivo))
		if err != nil || !a.underRoots(real) {
			return nil, fmt.Errorf("criativo %d: arquivo %s não existe ou está fora das pastas da loja", i+1, filepath.Base(c.Arquivo))
		}
		ext := strings.ToLower(filepath.Ext(real))
		kind := "imagem"
		thumb := ""
		switch {
		case ext == ".mp4":
			kind = "video"
			thumb = strings.TrimSuffix(real, ext) + "-previa-1.png"
			if _, err := os.Stat(thumb); err != nil {
				return nil, fmt.Errorf("criativo %d: o vídeo precisa ser um do criar_peca (com a prévia ao lado)", i+1)
			}
		case imageExt[ext]:
		default:
			return nil, fmt.Errorf("criativo %d: use vídeo .mp4 ou imagem .png ou .jpg", i+1)
		}
		f, err := hashFile(real)
		if err != nil {
			return nil, err
		}
		dst := filepath.Join(stage, fmt.Sprintf("%02d%s", i+1, ext))
		if err := copyFile(real, dst); err != nil {
			return nil, err
		}
		cr := adtestq.Creative{Path: dst, SHA256: f.SHA256, Size: f.Size, Kind: kind, Text: text, Headline: title, Hook: hook}
		if thumb != "" {
			cr.Thumb = filepath.Join(stage, fmt.Sprintf("%02d-capa.png", i+1))
			if err := copyFile(thumb, cr.Thumb); err != nil {
				return nil, err
			}
		}
		out = append(out, cr)
	}
	return out, nil
}

var objectiveLabel = map[string]string{"seguidores": "seguidores (perfil do Instagram)", "vendas": "vendas no site", "mensagens": "conversas no WhatsApp da loja"}
var audienceLabel = map[string]string{
	"goiania":     "Goiânia, 30 km",
	"brasil":      "Brasil, interesse em TCG",
	"remarketing": "Remarketing (site e Instagram, sem compradores)",
	"semelhante":  "Semelhante aos clientes (Brasil, sem compradores)",
	"clientes":    "Clientes que já compraram",
	"aberto":      "Aberto (Brasil, Advantage+ público)",
}

var salesEventLabel = map[string]string{"": "compra", "compra": "compra", "checkout": "início do checkout", "carrinho": "adição ao carrinho"}

// audienceReady refuses, before anything is created or spent, an audience whose
// Meta id is missing from anuncios.env.
func (a *app) audienceReady(audience string) error {
	key, ok := customAudienceEnv[audience]
	if !ok {
		return nil
	}
	env, err := readEnvFile(a.cfg.AdsEnv)
	if err != nil || len(idList(env[key])) == 0 {
		return fmt.Errorf("público %s ainda não existe: falta %s no anuncios.env. Nada foi criado nem gasto; use goiania ou brasil, ou espere o público ser criado", audience, key)
	}
	return nil
}

func (a *app) adDecideURL(t adtestq.Test, action string) string {
	q := url.Values{"acao": {action}, "t": {t.Token}}
	return a.cfg.OpdealsURL + "/api/aprovar-anuncio/" + url.PathEscape(t.ID) + "?" + q.Encode()
}

func (a *app) askAdApproval(ctx context.Context, t adtestq.Test, left int64) error {
	var b strings.Builder
	fmt.Fprintf(&b, "Objetivo: %s\nPúblico: %s\nVerba: %s em %d dias (sobra %s na semana)\n", objectiveLabel[t.Objective], audienceLabel[t.Audience], reais(t.BudgetCents), t.Days, reais(left))
	if t.Link != "" {
		fmt.Fprintf(&b, "Leva para: %s\n", t.Link)
	}
	if t.Objective == "vendas" {
		fmt.Fprintf(&b, "Otimiza: %s\n", salesEventLabel[t.Event])
	}
	if t.Consolidated {
		fmt.Fprintf(&b, "Campanha consolidada: %s\n", consolidatedLabel(t))
	}
	fmt.Fprintf(&b, "Corte: %s\n", cutLabel(t))
	fmt.Fprintf(&b, "Por quê: %s\n", t.Note)
	for i, c := range t.Creatives {
		text := []rune(c.Text)
		if len(text) > 160 {
			text = append(text[:160], '…')
		}
		fmt.Fprintf(&b, "\n%d. %s (%s): %s", i+1, c.Hook, c.Kind, string(text))
		if c.Link != "" {
			fmt.Fprintf(&b, "\n   leva para: %s", c.Link)
		}
	}
	actions := fmt.Sprintf("http, Aprovar, %s, method=POST, clear=true; http, Rejeitar, %s, method=POST, clear=true", a.adDecideURL(t, "aprovar"), a.adDecideURL(t, "rejeitar"))
	headers := map[string]string{"Title": "Aprovar teste de anúncio", "Actions": actions, "Tags": "moneybag", "Priority": "high"}
	preview := t.Creatives[0].Thumb
	if preview == "" {
		preview = t.Creatives[0].Path
	}
	_, err := a.pushWithPreview(ctx, headers, b.String(), preview)
	return err
}

type adStatusAd struct {
	// Numero é o número do criativo no teste, o que pausar_criativo pede.
	Numero int    `json:"numero"`
	Gancho string `json:"gancho"`
	Post   string `json:"post,omitempty"`
	// Link é a página do site para onde o anúncio leva (vendas).
	Link string `json:"link,omitempty"`
	// VeioDe: o anúncio veio ativo da semana anterior da consolidada.
	VeioDe    string `json:"veio_de,omitempty"`
	Gasto     string `json:"gasto,omitempty"`
	Resultado string `json:"resultado,omitempty"`
	// Corte é o que o corte automático conta (em teste de checkout, checkouts,
	// mesmo quando o resultado ainda mostra visitas).
	Corte   string `json:"corte,omitempty"`
	Pausado bool   `json:"pausado,omitempty"`
	Motivo  string `json:"motivo,omitempty"`
	// PausaPedida: o Tráfego pediu a pausa e a rodada ainda não pausou.
	PausaPedida bool `json:"pausa_pedida,omitempty"`
}

type adStatusItem struct {
	ID       string `json:"id"`
	Objetivo string `json:"objetivo"`
	Publico  string `json:"publico"`
	Verba    string `json:"verba"`
	Situacao string `json:"situacao"`
	Motivo   string `json:"motivo,omitempty"`
	Termina  string `json:"termina,omitempty"`
	Corte    string `json:"corte"`
	// Consolidada: a semana da campanha consolidada e o teste que ela continua.
	Consolidada string       `json:"consolidada,omitempty"`
	Continua    string       `json:"continua,omitempty"`
	Anuncios    []adStatusAd `json:"anuncios,omitempty"`
	// Produtos soma os anúncios por página do site (vendas).
	Produtos []adStatusProduct `json:"produtos,omitempty"`
	// Recusados are the creatives Meta would not run; the test went live without them.
	Recusados []string `json:"recusados,omitempty"`
	// EsperandoSubir são os criativos postos com adicionar_criativo que a rodada
	// ainda não subiu.
	EsperandoSubir []string `json:"esperando_subir,omitempty"`
	Resumo         string   `json:"resumo,omitempty"`
	Erro           string   `json:"erro,omitempty"`
}

type adStatusProduct struct {
	Link      string `json:"link"`
	Anuncios  int    `json:"anuncios"`
	Ativos    int    `json:"ativos"`
	Gasto     string `json:"gasto"`
	Resultado string `json:"resultado"`
	Corte     string `json:"corte,omitempty"`
}

type adStatusOutput struct {
	Testes      []adStatusItem `json:"testes"`
	SobraSemana string         `json:"sobra_na_semana"`
	// SobraMensagens is the separate buying budget (mensagens) still free.
	SobraMensagens string `json:"sobra_compra_de_cartas"`
}

func (a *app) toolAdTests(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, adStatusOutput, error) {
	var list struct {
		Items                  []adtestq.Test `json:"items"`
		AvailableCents         int64          `json:"availableCents"`
		AvailableMessagesCents int64          `json:"availableMessagesCents"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/adtests", nil, &list); err != nil {
		return nil, adStatusOutput{}, err
	}
	out := adStatusOutput{Testes: []adStatusItem{}, SobraSemana: reais(list.AvailableCents), SobraMensagens: reais(list.AvailableMessagesCents)}
	since := a.now().Add(-adStatusSince)
	for _, t := range list.Items {
		if t.CreatedAt.Before(since) {
			continue
		}
		item := adStatusItem{
			ID: t.ID, Objetivo: t.Objective, Publico: t.Audience, Verba: fmt.Sprintf("%s em %d dias", reais(t.BudgetCents), t.Days),
			Situacao: adStatusLabel[t.Status], Motivo: t.Note, Resumo: t.Summary, Erro: t.Error, Corte: cutLabel(t),
			Consolidada: consolidatedLabel(t),
		}
		if t.Meta != nil {
			item.Continua = t.Meta.ContinuesFrom
		}
		if !t.EndsAt.IsZero() {
			item.Termina = t.EndsAt.In(saoPaulo).Format("02/01 15:04")
		}
		if t.Meta != nil {
			for _, ad := range t.Meta.Ads {
				row := adStatusAd{Numero: ad.Creative + 1, Pausado: ad.Paused, Motivo: ad.Reason}
				for _, ask := range t.PauseAsks {
					if ask.Creative == ad.Creative && !ad.Paused {
						row.PausaPedida = true
					}
				}
				if ad.Creative >= 0 && ad.Creative < len(t.Creatives) {
					row.Gancho = t.Creatives[ad.Creative].Hook
					row.Post = t.Creatives[ad.Creative].Permalink
					row.VeioDe = t.Creatives[ad.Creative].CarriedFrom
					if t.Objective == "vendas" {
						row.Link = cmp.Or(t.Creatives[ad.Creative].Link, t.Link)
					}
				}
				if t.Meta.Metric != "" {
					row.Gasto = fmt.Sprintf("R$ %.2f", ad.Spend)
					row.Resultado = fmt.Sprintf("%.0f %s", ad.Results, t.Meta.Metric)
					if ad.Results > 0 {
						row.Resultado += fmt.Sprintf(", R$ %.2f cada", ad.Spend/ad.Results)
					}
				}
				if t.Meta.CutMetric != "" && t.Meta.CutMetric != t.Meta.Metric {
					row.Corte = fmt.Sprintf("%.0f %s", ad.Judged, t.Meta.CutMetric)
				}
				item.Anuncios = append(item.Anuncios, row)
			}
			for _, r := range t.Meta.Refused {
				item.Recusados = append(item.Recusados, refusedLine(t, r))
			}
			item.Produtos = productTotals(t, item.Anuncios)
		}
		for _, i := range adtestq.Pending(t) {
			item.EsperandoSubir = append(item.EsperandoSubir, fmt.Sprintf("%d. %s", i+1, t.Creatives[i].Hook))
		}
		out.Testes = append(out.Testes, item)
	}
	return nil, out, nil
}

// productTotals soma gasto e resultado dos anúncios de um teste de vendas por
// página do site, na ordem em que cada página aparece.
func productTotals(t adtestq.Test, rows []adStatusAd) []adStatusProduct {
	if t.Objective != "vendas" || t.Meta == nil || t.Meta.Metric == "" {
		return nil
	}
	type sum struct {
		ads, active          int
		spend, results, judg float64
	}
	var order []string
	by := map[string]*sum{}
	for i, ad := range t.Meta.Ads {
		link := rows[i].Link
		if by[link] == nil {
			by[link] = &sum{}
			order = append(order, link)
		}
		s := by[link]
		s.ads++
		if !ad.Paused {
			s.active++
		}
		s.spend += ad.Spend
		s.results += ad.Results
		s.judg += ad.Judged
	}
	out := make([]adStatusProduct, 0, len(order))
	for _, link := range order {
		s := by[link]
		p := adStatusProduct{Link: link, Anuncios: s.ads, Ativos: s.active, Gasto: fmt.Sprintf("R$ %.2f", s.spend), Resultado: fmt.Sprintf("%.0f %s", s.results, t.Meta.Metric)}
		if s.results > 0 {
			p.Resultado += fmt.Sprintf(", R$ %.2f cada", s.spend/s.results)
		}
		if t.Meta.CutMetric != "" && t.Meta.CutMetric != t.Meta.Metric {
			p.Corte = fmt.Sprintf("%.0f %s", s.judg, t.Meta.CutMetric)
		}
		out = append(out, p)
	}
	return out
}

// cutLabel diz em uma linha como o corte automático trata o teste.
func cutLabel(t adtestq.Test) string {
	if t.NoAdCut {
		return "sem corte automático por anúncio: o Meta distribui dentro do conjunto"
	}
	return fmt.Sprintf("por anúncio, só depois de %s gastos", reais(adtestq.CutFloor(t)))
}

func (a *app) adLog(line string) {
	f, err := os.OpenFile(filepath.Join(a.cfg.DataDir, "anuncios.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", a.now().In(saoPaulo).Format("2006-01-02 15:04"), line)
}
