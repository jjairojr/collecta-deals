package main

// Troca diária de criativo num teste que já está no ar: pôr um criativo revisado
// (adicionar_criativo) e pausar um anúncio que perdeu (pausar_criativo), sem mudar
// campanha, público, evento, verba nem datas. As duas ficam atrás de uma chave: o
// arquivo troca-de-anuncio.ligada na pasta da fila. Sem ele, as ferramentas recusam
// e a rodada dos anúncios não sobe nem pausa nada pedido por elas.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/adtestq"
)

const liveSwapSwitch = "troca-de-anuncio.ligada"

// liveSwapOn diz se a troca de criativo com o teste no ar está ligada.
func (a *app) liveSwapOn() bool {
	_, err := os.Stat(filepath.Join(a.cfg.DataDir, liveSwapSwitch))
	return err == nil
}

var errLiveSwapOff = errors.New("a troca de criativo com o teste no ar está desligada (falta o arquivo " + liveSwapSwitch + " na pasta da fila, ligado pelo Engenheiro com a liberação do Jairo). Nada foi mudado; até lá, troque criativo com um teste novo (propor_teste)")

// reviewRecord é o registro da Revisão: o id do parecer (8 letras de 0-9a-f, como
// nas notas do banco) e a palavra aprovado.
var (
	reviewID       = regexp.MustCompile(`(?i)\b[0-9a-f]{8}\b`)
	reviewApproved = regexp.MustCompile(`(?i)aprovad`)
)

func (a *app) addLiveSwapTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "adicionar_criativo",
		Description: "Para o Tráfego, na troca diária. Põe 1 criativo novo, já aprovado pela Revisão, num teste de anúncio que já está no ar: vira um anúncio no mesmo conjunto, com a mesma campanha, público, evento, verba e data de fim (nada disso muda e a verba da semana não aumenta). Sobe na próxima rodada dos anúncios (até 30 min). No máximo 5 anúncios ativos por teste (contando os que esperam subir) e 15 criativos no total; na campanha consolidada, 20 ativos e 40 no total. Precisa do registro da Revisão (id do parecer e APROVADO). Só funciona com a chave da troca ligada.",
	}, a.toolAddCreative)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "pausar_criativo",
		Description: "Para o Tráfego, no corte diário. Pausa 1 anúncio (não a campanha) de um teste no ar, pelo número do criativo em testes_anuncio, sempre deixando pelo menos 1 anúncio ativo. Corte por desempenho segue o piso do teste (campo corte de testes_anuncio; padrão R$ 50 gastos sem checkout); motivo que não é desempenho (direito de imagem, prazo) pode ser antes. Pausa na próxima rodada dos anúncios (até 30 min); a verba do teste continua a mesma e vai para os anúncios que ficam. Só funciona com a chave da troca ligada.",
	}, a.toolPauseCreative)
}

type addCreativeInput struct {
	Teste    string          `json:"teste" jsonschema:"id do teste no ar (o id de testes_anuncio)"`
	Criativo adCreativeInput `json:"criativo" jsonschema:"o criativo novo, com os mesmos campos da propor_teste"`
	Revisao  string          `json:"revisao" jsonschema:"registro da Revisão que aprovou este criativo: o id do parecer (8 letras, ex.: af84d1b1) e APROVADO; ex.: Revisão af84d1b1 APROVADO 04/12"`
}

type addCreativeOutput struct {
	Teste    string `json:"teste"`
	Criativo int    `json:"criativo"`
	Gancho   string `json:"gancho"`
	Ativos   int    `json:"anuncios_ativos"`
	Verba    string `json:"verba"`
	Proximo  string `json:"proximo"`
}

// runningTest lê um teste no ar pelo id.
func (a *app) runningTest(ctx context.Context, id string) (adtestq.Test, error) {
	var list struct {
		Items []adtestq.Test `json:"items"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/adtests?status="+adtestq.StatusRunning, nil, &list); err != nil {
		return adtestq.Test{}, err
	}
	for _, t := range list.Items {
		if t.ID == id {
			if t.Meta == nil {
				return adtestq.Test{}, fmt.Errorf("teste %s no ar sem os ids do Meta", id)
			}
			return t, nil
		}
	}
	return adtestq.Test{}, fmt.Errorf("teste %q não está no ar: veja os ids em testes_anuncio", id)
}

func liveAds(t adtestq.Test) int {
	n := 0
	if t.Meta != nil {
		for _, ad := range t.Meta.Ads {
			if !ad.Paused {
				n++
			}
		}
	}
	return n
}

func (a *app) toolAddCreative(ctx context.Context, _ *mcp.CallToolRequest, in addCreativeInput) (*mcp.CallToolResult, addCreativeOutput, error) {
	if !a.liveSwapOn() {
		return nil, addCreativeOutput{}, errLiveSwapOff
	}
	review := cleanLine(in.Revisao)
	if !reviewID.MatchString(review) || !reviewApproved.MatchString(review) {
		return nil, addCreativeOutput{}, errors.New("revisao precisa do id do parecer da Revisão (8 letras, ex.: af84d1b1) e da palavra APROVADO: criativo sem Revisão não entra")
	}
	id := strings.TrimSpace(in.Teste)
	t, err := a.runningTest(ctx, id)
	if err != nil {
		return nil, addCreativeOutput{}, err
	}
	link := ""
	if strings.TrimSpace(in.Criativo.Link) != "" {
		if t.Objective != "vendas" {
			return nil, addCreativeOutput{}, errors.New("link por criativo só existe em vendas")
		}
		if link, err = a.checkedSiteLink(ctx, in.Criativo.Link); err != nil {
			return nil, addCreativeOutput{}, err
		}
	}
	stage := filepath.Join(a.cfg.DataDir, "anuncios", t.ID+"-"+randomID())
	creatives, err := a.stageCreatives(ctx, stage, []adCreativeInput{in.Criativo})
	if err != nil {
		_ = os.RemoveAll(stage)
		return nil, addCreativeOutput{}, err
	}
	c := creatives[0]
	c.Link, c.Review = link, review
	var updated adtestq.Test
	if err := a.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/creatives", c, &updated); err != nil {
		_ = os.RemoveAll(stage)
		return nil, addCreativeOutput{}, err
	}
	n := len(updated.Creatives)
	a.adLog(fmt.Sprintf("criativo posto %s %d %s (%s)", t.ID, n, c.Hook, review))
	return nil, addCreativeOutput{
		Teste: t.ID, Criativo: n, Gancho: c.Hook, Ativos: liveAds(updated),
		Verba:   fmt.Sprintf("%s até %s, a mesma de antes", reais(t.BudgetCents), t.EndsAt.In(saoPaulo).Format("02/01 15:04")),
		Proximo: fmt.Sprintf("o criativo %d sobe como anúncio no mesmo conjunto na próxima rodada dos anúncios (até 30 min). Confira em testes_anuncio; se o Meta recusar, ele aparece em recusados e nada mais muda.", n),
	}, nil
}

type pauseCreativeInput struct {
	Teste    string `json:"teste" jsonschema:"id do teste no ar (o id de testes_anuncio)"`
	Criativo int    `json:"criativo" jsonschema:"número do criativo a pausar, o campo numero de testes_anuncio"`
	Motivo   string `json:"motivo" jsonschema:"uma linha: por que perdeu no corte (ex.: R$ 30 gastos e nenhum checkout)"`
}

type pauseCreativeOutput struct {
	Teste    string `json:"teste"`
	Criativo int    `json:"criativo"`
	Gancho   string `json:"gancho"`
	Ficam    int    `json:"ficam_ativos"`
	Proximo  string `json:"proximo"`
}

func (a *app) toolPauseCreative(ctx context.Context, _ *mcp.CallToolRequest, in pauseCreativeInput) (*mcp.CallToolResult, pauseCreativeOutput, error) {
	if !a.liveSwapOn() {
		return nil, pauseCreativeOutput{}, errLiveSwapOff
	}
	reason := cleanLine(in.Motivo)
	if reason == "" {
		return nil, pauseCreativeOutput{}, errors.New("motivo vazio")
	}
	id := strings.TrimSpace(in.Teste)
	t, err := a.runningTest(ctx, id)
	if err != nil {
		return nil, pauseCreativeOutput{}, err
	}
	index := in.Criativo - 1
	if index < 0 || index >= len(t.Creatives) {
		return nil, pauseCreativeOutput{}, fmt.Errorf("criativo %d não existe no teste %s: use o numero de testes_anuncio", in.Criativo, t.ID)
	}
	var updated adtestq.Test
	if err := a.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/pause", map[string]any{"creative": index, "reason": reason}, &updated); err != nil {
		return nil, pauseCreativeOutput{}, err
	}
	a.adLog(fmt.Sprintf("pausa pedida %s criativo %d: %s", t.ID, in.Criativo, reason))
	return nil, pauseCreativeOutput{
		Teste: t.ID, Criativo: in.Criativo, Gancho: t.Creatives[index].Hook, Ficam: liveAds(updated) - len(updated.PauseAsks),
		Proximo: "o anúncio pausa no Meta na próxima rodada dos anúncios (até 30 min); a campanha e a verba continuam. Confira em testes_anuncio.",
	}, nil
}

// campaignStopped diz se a campanha do teste foi pausada (ou arquivada, ou
// apagada) no Meta por alguém: o teste foi trocado e encerra com o gasto real.
func (e *executor) campaignStopped(ctx context.Context, t adtestq.Test) (bool, error) {
	var c struct {
		EffectiveStatus string `json:"effective_status"`
	}
	if err := e.g.get(ctx, t.Meta.CampaignID, url.Values{"fields": {"effective_status"}}, &c); err != nil {
		return false, err
	}
	switch c.EffectiveStatus {
	case "PAUSED", "ARCHIVED", "DELETED":
		return true, nil
	}
	return false, nil
}

// applyPauseAsks pausa no Meta os anúncios que o Tráfego pediu, sempre deixando
// pelo menos 1 ativo. Um pedido que falhou fica para a próxima rodada.
func (e *executor) applyPauseAsks(ctx context.Context, t adtestq.Test, meta *adtestq.Meta) []string {
	var lines []string
	for _, ask := range t.PauseAsks {
		idx := -1
		for i, ad := range meta.Ads {
			if ad.Creative == ask.Creative && !ad.Paused {
				idx = i
			}
		}
		if idx < 0 {
			continue
		}
		active := 0
		for _, ad := range meta.Ads {
			if !ad.Paused {
				active++
			}
		}
		if active <= 1 {
			e.app.adLog(fmt.Sprintf("pausa não feita %s criativo %d: é o último anúncio ativo", t.ID, ask.Creative+1))
			continue
		}
		ad := &meta.Ads[idx]
		if err := e.g.post(ctx, ad.ID, url.Values{"status": {"PAUSED"}}, nil); err != nil {
			e.app.adLog(fmt.Sprintf("não pausou %s: %v", ad.ID, err))
			continue
		}
		ad.Paused = true
		ad.Reason = "pausado pelo Tráfego: " + ask.Reason
		lines = append(lines, fmt.Sprintf("criativo %d: %s", ask.Creative+1, ad.Reason))
	}
	return lines
}

// addPending sobe como anúncio, no mesmo conjunto e já ativo, cada criativo posto
// com o teste no ar. Arquivo trocado depois da Revisão ou recusa do Meta deixam o
// criativo de fora (em Refused), sem mexer no resto do teste.
func (e *executor) addPending(ctx context.Context, t adtestq.Test, meta *adtestq.Meta) []string {
	var lines []string
	for _, i := range adtestq.Pending(adtestq.Test{Creatives: t.Creatives, Meta: meta}) {
		c := t.Creatives[i]
		var err error
		if c.Kind != "post" {
			got, herr := hashFile(c.Path)
			switch {
			case herr != nil:
				err = herr
			case got.SHA256 != c.SHA256:
				err = fmt.Errorf("%s mudou depois da Revisão", filepath.Base(c.Path))
			}
		}
		creativeID := ""
		if err == nil {
			creativeID, err = e.creative(ctx, t, i, c)
		}
		var created struct {
			ID string `json:"id"`
		}
		if err == nil {
			err = e.g.post(ctx, e.g.cfg.Account+"/ads", url.Values{
				"name": {fmt.Sprintf("%s %d %s", t.ID, i+1, c.Hook)}, "adset_id": {meta.AdSetID},
				"creative": {jsonParam(map[string]string{"creative_id": creativeID})}, "status": {"ACTIVE"},
			}, &created)
		}
		if err != nil {
			meta.Refused = append(meta.Refused, adtestq.Refused{Creative: i, Reason: err.Error()})
			e.app.adLog(fmt.Sprintf("criativo novo recusado %s: %s", t.ID, refusedLine(t, adtestq.Refused{Creative: i, Reason: err.Error()})))
			lines = append(lines, fmt.Sprintf("criativo %d (%s) ficou de fora: %v", i+1, c.Hook, err))
			continue
		}
		meta.Ads = append(meta.Ads, adtestq.MetaAd{ID: created.ID, Creative: i})
		e.app.adLog(fmt.Sprintf("criativo novo no ar %s %d %s anúncio %s", t.ID, i+1, c.Hook, created.ID))
		lines = append(lines, fmt.Sprintf("criativo %d (%s) no ar", i+1, c.Hook))
	}
	return lines
}
