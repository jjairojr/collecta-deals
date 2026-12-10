package main

// Campanha consolidada de vendas (Jairo, 10/12/2026: "Pode fazer a 1 e a 2 ai";
// desenho combinado com a Coordenação Tráfego no mesmo dia). Em vez de uma
// campanha por teste, 1 campanha e 1 conjunto (público aberto, otimizando
// checkout) que continuam de semana em semana, com os criativos somados até 20
// ativos. Cada semana continua sendo uma verba aprovada (um teste consolidado,
// com Week = a segunda-feira da semana), até o teto da semana:
//   - a primeira semana cria a campanha, como um teste comum, mas vai até o fim
//     da semana dela;
//   - a semana seguinte, quando aprovada, não cria nada: a partir de 1 hora antes
//     de a semana começar, soma a verba nova ao que o conjunto já gastou (verba
//     total do conjunto), estende a data de fim até o fim da semana nova, leva os
//     anúncios ativos (com o aprendizado do Meta) e sobe os criativos novos no
//     mesmo conjunto. O teste anterior fecha com o gasto real dele;
//   - sem a semana seguinte aprovada, o conjunto para sozinho na data de fim: nada
//     é gasto sem verba aprovada.

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"opdeals/internal/adtestq"
)

// consolidatedLead é quanto antes do começo da semana a verba nova pode continuar
// o conjunto, para ele não parar na virada (a rodada dos anúncios roda a cada 30 min).
const consolidatedLead = time.Hour

// testEnd é quando o conjunto de um teste para: o fim da semana, num consolidado;
// senão, os dias aprovados a partir do início.
func testEnd(t adtestq.Test, start time.Time) time.Time {
	if t.Consolidated {
		return adtestq.WeekEnd(t.Week)
	}
	return start.Add(time.Duration(t.Days) * 24 * time.Hour)
}

// launchConsolidated cuida da subida de uma semana da consolidada. done=false
// quando não há consolidado no ar para continuar: a semana cria a campanha como
// um teste comum.
func (e *executor) launchConsolidated(ctx context.Context, t adtestq.Test) (bool, error) {
	start, ok := adtestq.WeekStart(t.Week)
	if !ok {
		return true, e.failLaunch(ctx, t, adtestq.Meta{}, fmt.Errorf("semana %q inválida", t.Week))
	}
	now := e.app.now()
	if now.Before(start.Add(-consolidatedLead)) {
		return true, nil // aprovada antes da hora: espera a semana dela
	}
	if !now.Before(adtestq.WeekEnd(t.Week)) {
		return true, e.failLaunch(ctx, t, adtestq.Meta{}, fmt.Errorf("a semana de %s já acabou e a verba não foi usada", start.Format("02/01")))
	}
	running, err := e.list(ctx, adtestq.StatusRunning)
	if err != nil {
		return true, err
	}
	var prev *adtestq.Test
	for i, x := range running {
		if !x.Consolidated || x.Meta == nil || x.ID == t.ID || continuedBy(running, x.ID) {
			continue
		}
		if prev != nil {
			return true, fmt.Errorf("há dois consolidados no ar (%s e %s): confira antes de continuar", prev.ID, x.ID)
		}
		prev = &running[i]
	}
	if prev == nil {
		if len(t.Creatives) < adtestq.MinCreatives {
			return true, e.failLaunch(ctx, t, adtestq.Meta{}, fmt.Errorf("não há consolidado no ar para continuar e a primeira semana precisa de pelo menos %d criativos", adtestq.MinCreatives))
		}
		return false, nil
	}
	stopped, err := e.campaignStopped(ctx, *prev)
	if err != nil {
		return true, err
	}
	if stopped {
		// Alguém pausou a campanha: não reativa por conta própria. A semana nova sobe
		// como campanha nova, e a revisão fecha a anterior com o gasto real.
		if len(t.Creatives) < adtestq.MinCreatives {
			return true, e.failLaunch(ctx, t, adtestq.Meta{}, fmt.Errorf("a campanha consolidada %s foi pausada no Meta e a semana nova não tem os %d criativos para começar outra", prev.Meta.CampaignID, adtestq.MinCreatives))
		}
		return false, nil
	}
	return true, e.continueConsolidated(ctx, t, *prev)
}

func hasTest(list []adtestq.Test, id string) bool {
	for _, x := range list {
		if x.ID == id {
			return true
		}
	}
	return false
}

// continuedBy diz se algum teste no ar continua o conjunto do teste id.
func continuedBy(running []adtestq.Test, id string) bool {
	for _, x := range running {
		if x.Meta != nil && x.Meta.ContinuesFrom == id {
			return true
		}
	}
	return false
}

// adSetSpent é quanto o conjunto gastou desde que nasceu, em centavos.
func (e *executor) adSetSpent(ctx context.Context, adSetID string) (int64, error) {
	var res struct {
		Data []insightRow `json:"data"`
	}
	if err := e.g.get(ctx, adSetID+"/insights", url.Values{
		"level": {"ad"}, "date_preset": {"maximum"}, "fields": {"ad_id,spend"},
	}, &res); err != nil {
		return 0, err
	}
	var spent float64
	for _, r := range res.Data {
		spent += number(r.Spend)
	}
	return int64(math.Round(spent * 100)), nil
}

func (e *executor) setAdSetBudget(ctx context.Context, adSetID string, lifetimeCents int64, end time.Time) error {
	return e.g.post(ctx, adSetID, url.Values{
		"lifetime_budget": {strconv.FormatInt(lifetimeCents, 10)},
		"end_time":        {end.In(saoPaulo).Format(time.RFC3339)},
	}, nil)
}

// continueConsolidated põe a semana t no conjunto da semana prev.
func (e *executor) continueConsolidated(ctx context.Context, t, prev adtestq.Test) error {
	for _, c := range t.Creatives {
		if c.Kind == "post" {
			continue
		}
		got, err := hashFile(c.Path)
		if err != nil {
			return e.failLaunch(ctx, t, adtestq.Meta{}, err)
		}
		if got.SHA256 != c.SHA256 {
			return e.failLaunch(ctx, t, adtestq.Meta{}, fmt.Errorf("%s mudou depois da aprovação", c.Path))
		}
	}
	spent, err := e.adSetSpent(ctx, prev.Meta.AdSetID)
	if err != nil {
		return err
	}
	endsAt := testEnd(t, e.app.now())
	if err := e.setAdSetBudget(ctx, prev.Meta.AdSetID, spent+t.BudgetCents, endsAt); err != nil {
		return err
	}
	meta := adtestq.Meta{CampaignID: prev.Meta.CampaignID, AdSetID: prev.Meta.AdSetID, ContinuesFrom: prev.ID, BaseSpentCents: spent}
	var carried []adtestq.Creative
	for _, ad := range prev.Meta.Ads {
		if ad.Paused || ad.Creative < 0 || ad.Creative >= len(prev.Creatives) {
			continue
		}
		c := prev.Creatives[ad.Creative]
		c.CarriedFrom, c.AddedAt = prev.ID, time.Time{}
		carried = append(carried, c)
		ad.Creative = len(t.Creatives) + len(carried) - 1
		meta.Ads = append(meta.Ads, ad)
	}
	if err := e.app.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/started", map[string]any{"meta": meta, "endsAt": endsAt, "carried": carried}, nil); err != nil {
		// Sem registro, o conjunto volta à verba e à data da semana anterior: nada
		// da verba nova é gasto antes de o painel registrar (a próxima rodada tenta de
		// novo). Se o painel registrou e só a resposta se perdeu, fica como está.
		if still, lerr := e.list(ctx, adtestq.StatusApproved); lerr == nil && !hasTest(still, t.ID) {
			return err
		}
		prevEnd := prev.EndsAt
		if rerr := e.setAdSetBudget(ctx, prev.Meta.AdSetID, prev.Meta.BaseSpentCents+prev.BudgetCents, prevEnd); rerr != nil {
			err = errors.Join(err, fmt.Errorf("e o conjunto %s não voltou à verba anterior: %v", prev.Meta.AdSetID, rerr))
		}
		return err
	}
	e.app.adLog(fmt.Sprintf("consolidada %s continua %s no conjunto %s: %d anúncios levados, verba %s até %s", t.ID, prev.ID, meta.AdSetID, len(meta.Ads), reais(t.BudgetCents), endsAt.In(saoPaulo).Format("02/01 15:04")))
	if err := e.finishContinued(ctx, prev, t.ID); err != nil {
		e.app.adLog(fmt.Sprintf("consolidada %s: a semana anterior %s não fechou agora (%v); a próxima rodada fecha", t.ID, prev.ID, err))
	}
	e.notify(ctx, "Campanha consolidada: semana nova", "default", "rocket", fmt.Sprintf("Vendas, mesma campanha e conjunto: %s até %s, %d anúncios que vieram ativos e %d criativos novos subindo.", reais(t.BudgetCents), endsAt.In(saoPaulo).Format("02/01 15:04"), len(meta.Ads), len(t.Creatives)))
	return nil
}

// finishContinued fecha a semana prev, que o teste next continuou, com o gasto
// real dela: o do conjunto até agora menos o que ele tinha quando ela começou.
func (e *executor) finishContinued(ctx context.Context, prev adtestq.Test, next string) error {
	var res struct {
		Data []insightRow `json:"data"`
	}
	if err := e.g.get(ctx, prev.Meta.AdSetID+"/insights", url.Values{
		"level": {"ad"}, "date_preset": {"maximum"}, "fields": {"ad_id,spend,clicks,inline_link_clicks,actions"},
	}, &res); err != nil {
		return err
	}
	metric, count := measureTest(prev, res.Data)
	byAd := map[string]insightRow{}
	var total float64
	for _, r := range res.Data {
		byAd[r.AdID] = r
		total += number(r.Spend)
	}
	results := make([]adResult, len(prev.Meta.Ads))
	for i, ad := range prev.Meta.Ads {
		r := byAd[ad.ID]
		results[i] = adResult{index: i, spend: number(r.Spend), results: count(r), purchases: purchasesOf(r)}
	}
	own := max(0, total-float64(prev.Meta.BaseSpentCents)/100)
	summary := summarizeSpent(prev, *prev.Meta, results, metric, own) + "\nContinua no teste " + next + ": mesma campanha e conjunto. Os números por anúncio são o acumulado no conjunto."
	spentCents := int64(math.Round(own * 100))
	if err := e.app.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(prev.ID)+"/finished", map[string]any{"summary": summary, "spentCents": spentCents}, nil); err != nil {
		return err
	}
	e.app.adLog(fmt.Sprintf("terminado %s (continua em %s): R$ %.2f gastos na semana", prev.ID, next, own))
	return nil
}

// closeContinued fecha as semanas que outra já continuou e não fecharam na hora
// (o painel falhou no meio). Devolve os ids fechados agora.
func (e *executor) closeContinued(ctx context.Context, running []adtestq.Test) (map[string]bool, []error) {
	closed := map[string]bool{}
	var errs []error
	for _, next := range running {
		if next.Meta == nil || next.Meta.ContinuesFrom == "" {
			continue
		}
		for _, prev := range running {
			if prev.ID != next.Meta.ContinuesFrom || prev.Meta == nil {
				continue
			}
			if err := e.finishContinued(ctx, prev, next.ID); err != nil {
				errs = append(errs, fmt.Errorf("teste %s: %w", prev.ID, err))
				continue
			}
			closed[prev.ID] = true
		}
	}
	return closed, errs
}
