package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"

	"opdeals/internal/gaevents"
)

// Compras e reembolsos do site para o GA4 (Measurement Protocol). A cada rodada
// de anúncios, com GA4_MP=on, o que o painel monta em GET /api/ga/events vai ao
// GA com GA4_MEASUREMENT_ID e GA4_API_SECRET de anuncios.env. Com GA4_MP_TESTE=on
// vai ao endereço de validação do GA, que responde o que está errado e não conta
// nada; nesse caso o envio não fica marcado, para a rodada de verdade mandar.
// O estado guarda só as chaves já enviadas; o log, contagens e chaves. O segredo
// nunca vai ao log: o erro de rede sai sem o endereço.

const (
	ga4StateFile = "ga4-enviados.json"
	ga4Endpoint  = "https://www.google-analytics.com"
)

type ga4Config struct {
	MeasurementID string
	APISecret     string
	Debug         bool
	BaseURL       string // para teste; vazio = ga4Endpoint
}

type ga4In struct {
	Hits    []gaevents.Hit `json:"hits"`
	Skipped struct {
		SiteSemGA int `json:"site_sem_ga"`
	} `json:"skipped"`
}

type ga4Result struct {
	Sent, Already, Failed int
}

func sendGA4(ctx context.Context, a *app, client *http.Client, cfg ga4Config) (ga4Result, error) {
	var res ga4Result
	if cfg.MeasurementID == "" || cfg.APISecret == "" {
		return res, errors.New("GA4_MEASUREMENT_ID ou GA4_API_SECRET não definido em anuncios.env: as compras não vão ao GA")
	}
	var in ga4In
	if err := a.call(ctx, http.MethodGet, "/api/ga/events", nil, &in); err != nil {
		return res, fmt.Errorf("não li as compras do painel para o GA: %w", err)
	}
	statePath := filepath.Join(a.cfg.DataDir, ga4StateFile)
	sent := loadSent(statePath)
	now := a.now()
	base := cfg.BaseURL
	if base == "" {
		base = ga4Endpoint
	}
	path := "/mp/collect"
	if cfg.Debug {
		path = "/debug/mp/collect"
	}
	endpoint := base + path + "?" + url.Values{"measurement_id": {cfg.MeasurementID}, "api_secret": {cfg.APISecret}}.Encode()
	var errs []error
	for _, h := range in.Hits {
		if _, done := sent[h.Key]; done {
			res.Already++
			continue
		}
		answer, err := postGA4(ctx, client, endpoint, h)
		if err != nil {
			res.Failed++
			errs = append(errs, fmt.Errorf("GA %s: %v", h.Key, err))
			continue
		}
		res.Sent++
		if cfg.Debug {
			a.adLog(fmt.Sprintf("GA %s (teste): resposta do GA: %s", h.Key, oneLine(answer)))
			continue
		}
		sent[h.Key] = now
	}
	for id, at := range sent {
		if now.Sub(at) > capiKeep {
			delete(sent, id)
		}
	}
	if err := saveSent(statePath, sent); err != nil {
		errs = append(errs, err)
	}
	mode := ""
	if cfg.Debug {
		mode = " (teste)"
	}
	a.adLog(fmt.Sprintf("GA%s: %d enviados, %d já enviados, %d falharam; fora: %d do site sem cookie do GA",
		mode, res.Sent, res.Already, res.Failed, in.Skipped.SiteSemGA))
	for _, err := range errs {
		a.adLog("GA não enviado: " + err.Error())
	}
	return res, errors.Join(errs...)
}

func postGA4(ctx context.Context, client *http.Client, endpoint string, h gaevents.Hit) (json.RawMessage, error) {
	body, err := h.Payload()
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("endereço do GA inválido")
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		// O *url.Error traz o endereço, com o api_secret: sai só a causa.
		var uerr *url.Error
		if errors.As(err, &uerr) {
			return nil, uerr.Err
		}
		return nil, errors.New("falha de rede")
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode/100 != 2 {
		return nil, fmt.Errorf("GA respondeu %d", resp.StatusCode)
	}
	if len(bytes.TrimSpace(data)) == 0 {
		data = []byte("{}")
	}
	return data, nil
}
