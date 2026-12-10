package main

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/adtestq"
)

const (
	pauseRatio      = 2.0
	minActiveAds    = 2
	finishGrace     = time.Hour
	launchDelay     = 5 * time.Minute
	videoPollEvery  = 10 * time.Second
	videoPollMax    = 10 * time.Minute
	storeLatitude   = -16.6799
	storeLongitude  = -49.2659
	storeRadiusKm   = 30
	audienceMinAge  = 18
	audienceMaxAge  = 65
	metaErrorMaxLen = 300
)

var brazilInterests = []string{"Pokémon", "One Piece", "Trading card game"}

// Posicionamentos fixos: só Facebook e Instagram, em feed, stories e reels. Sem
// Audience Network e sem Messenger, que gastam com clique de baixa qualidade.
var placements = map[string]any{
	"publisher_platforms": []string{"facebook", "instagram"},
	"facebook_positions":  []string{"feed", "story", "facebook_reels"},
	"instagram_positions": []string{"stream", "story", "reels"},
}

type metaConfig struct {
	Token      string
	Account    string
	PageID     string
	IGUserID   string
	IGUsername string
	PixelID    string
	// Públicos personalizados criados no Meta para o público remarketing: quem entra
	// e quem sai (compradores). IDs separados por vírgula no anuncios.env.
	Remarketing []string
	Buyers      []string
	// Lookalike is the Meta lookalike audience of the store's buyers (público semelhante).
	Lookalike []string
	// WhatsApp is the store's WhatsApp number (digits, with country code), sent
	// with the Page on "mensagens" ads. Optional: without it Meta uses the number
	// linked to the Page.
	WhatsApp    string
	BaseURL     string
	Cloudflared string
	Trials      bool
}

// idList lê "id1, id2" do anuncios.env e devolve só os ids não vazios.
func idList(raw string) []string {
	var ids []string
	for _, id := range strings.Split(raw, ",") {
		if id = strings.TrimSpace(id); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}

func loadMetaConfig(getenv func(string) string) (metaConfig, error) {
	version := cmp.Or(getenv("META_VERSAO"), "v27.0")
	cfg := metaConfig{
		Token:       getenv("META_TOKEN"),
		Account:     getenv("META_CONTA"),
		PageID:      getenv("META_PAGINA"),
		IGUserID:    getenv("META_INSTAGRAM_ID"),
		IGUsername:  cmp.Or(getenv("META_INSTAGRAM_USUARIO"), "tcgcollecta"),
		PixelID:     getenv("META_PIXEL"),
		BaseURL:     strings.TrimRight(cmp.Or(getenv("META_URL"), "https://graph.facebook.com"), "/") + "/" + version,
		Cloudflared: cmp.Or(getenv("META_CLOUDFLARED"), "/opt/homebrew/bin/cloudflared"),
		Trials:      getenv("META_REELS_TESTE") == "on",
		Remarketing: idList(getenv("META_PUBLICO_REMARKETING")),
		Buyers:      idList(getenv("META_PUBLICO_COMPRADORES")),
		Lookalike:   idList(getenv("META_PUBLICO_SEMELHANTE")),
		WhatsApp:    digitsOnly(getenv("META_WHATSAPP")),
	}
	for name, v := range map[string]string{"META_TOKEN": cfg.Token, "META_CONTA": cfg.Account, "META_PAGINA": cfg.PageID, "META_INSTAGRAM_ID": cfg.IGUserID} {
		if v == "" {
			return cfg, fmt.Errorf("%s não definido em anuncios.env", name)
		}
	}
	if !strings.HasPrefix(cfg.Account, "act_") {
		cfg.Account = "act_" + cfg.Account
	}
	return cfg, nil
}

func readEnvFile(path string) (map[string]string, error) {
	fh, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer fh.Close()
	out := map[string]string{}
	sc := bufio.NewScanner(fh)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		out[strings.TrimSpace(k)] = strings.Trim(strings.TrimSpace(v), `"'`)
	}
	return out, sc.Err()
}

type graph struct {
	cfg    metaConfig
	client *http.Client
}

type graphError struct {
	Error struct {
		Message      string `json:"message"`
		UserMessage  string `json:"error_user_msg"`
		Code         int    `json:"code"`
		ErrorSubcode int    `json:"error_subcode"`
	} `json:"error"`
}

func (g *graph) do(req *http.Request, out any) error {
	resp, err := g.client.Do(req)
	if err != nil {
		return fmt.Errorf("Meta fora do ar: %v", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(body, &ge)
		msg := cmp.Or(ge.Error.UserMessage, ge.Error.Message, strings.TrimSpace(string(body)))
		if len(msg) > metaErrorMaxLen {
			msg = msg[:metaErrorMaxLen]
		}
		return fmt.Errorf("Meta recusou (%d/%d): %s", ge.Error.Code, ge.Error.ErrorSubcode, msg)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(body, out)
}

func (g *graph) post(ctx context.Context, path string, params url.Values, out any) error {
	params.Set("access_token", g.cfg.Token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, g.cfg.BaseURL+"/"+path, strings.NewReader(params.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return g.do(req, out)
}

func (g *graph) get(ctx context.Context, path string, params url.Values, out any) error {
	params.Set("access_token", g.cfg.Token)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.cfg.BaseURL+"/"+path+"?"+params.Encode(), nil)
	if err != nil {
		return err
	}
	return g.do(req, out)
}

func (g *graph) upload(ctx context.Context, path, field, file string, params url.Values, out any) error {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	params.Set("access_token", g.cfg.Token)
	for k, vs := range params {
		for _, v := range vs {
			if err := mw.WriteField(k, v); err != nil {
				return err
			}
		}
	}
	part, err := mw.CreateFormFile(field, filepath.Base(file))
	if err != nil {
		return err
	}
	fh, err := os.Open(file)
	if err != nil {
		return err
	}
	_, err = io.Copy(part, fh)
	fh.Close()
	if err != nil {
		return err
	}
	if err := mw.Close(); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, g.cfg.BaseURL+"/"+path, &body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return g.do(req, out)
}

func jsonParam(v any) string {
	data, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(data)
}

type executor struct {
	app       *app
	g         *graph
	pollEvery time.Duration
	pollMax   time.Duration
	host      videoHost
	// startedWait é a espera entre as tentativas de registrar no painel um teste
	// que já subiu no Meta.
	startedWait time.Duration
}

func newExecutor(a *app, mc metaConfig, client *http.Client) *executor {
	return &executor{app: a, g: &graph{cfg: mc, client: client}, pollEvery: videoPollEvery, pollMax: videoPollMax, host: tunnelHost{binary: mc.Cloudflared}, startedWait: 10 * time.Second}
}

func (e *executor) list(ctx context.Context, status string) ([]adtestq.Test, error) {
	var list struct {
		Items []adtestq.Test `json:"items"`
	}
	if err := e.app.call(ctx, http.MethodGet, "/api/adtests?status="+status, nil, &list); err != nil {
		return nil, err
	}
	return list.Items, nil
}

func (e *executor) run(ctx context.Context) error {
	errs := e.publishTrials(ctx)
	approved, err := e.list(ctx, adtestq.StatusApproved)
	if err != nil {
		return errors.Join(append(errs, err)...)
	}
	for _, t := range approved {
		if err := e.launch(ctx, t); err != nil {
			errs = append(errs, fmt.Errorf("teste %s: %w", t.ID, err))
		}
	}
	running, err := e.list(ctx, adtestq.StatusRunning)
	if err != nil {
		return errors.Join(append(errs, err)...)
	}
	closed, cerrs := e.closeContinued(ctx, running)
	errs = append(errs, cerrs...)
	for _, t := range running {
		if closed[t.ID] || continuedBy(running, t.ID) {
			continue // a semana seguinte da consolidada já continuou este conjunto
		}
		if err := e.review(ctx, t); err != nil {
			errs = append(errs, fmt.Errorf("teste %s: %w", t.ID, err))
		}
	}
	return errors.Join(errs...)
}

func (e *executor) notify(ctx context.Context, title, priority, tags, text string) {
	if err := e.app.push(ctx, map[string]string{"Title": title, "Priority": priority, "Tags": tags}, strings.NewReader(text)); err != nil {
		e.app.adLog("aviso não chegou: " + err.Error())
	}
}

func (e *executor) launch(ctx context.Context, t adtestq.Test) error {
	if t.Consolidated {
		if done, err := e.launchConsolidated(ctx, t); done || err != nil {
			return err
		}
	}
	// Antes de criar: o teste pode já ter subido numa rodada em que o painel não
	// registrou. Sem conseguir conferir, não cria (melhor esperar que duplicar).
	found, foundEnd, leftovers, err := e.recoverLaunched(ctx, t)
	if err != nil {
		return err
	}
	for _, id := range leftovers {
		if err := e.g.post(ctx, id, url.Values{"status": {"PAUSED"}}, nil); err != nil {
			return fmt.Errorf("sobra %s de uma subida anterior não pausou: %w", id, err)
		}
		e.app.adLog(fmt.Sprintf("sobra pausada %s: campanha %s de uma subida anterior que não terminou", t.ID, id))
	}
	if found != nil {
		if err := e.activate(ctx, t, *found); err != nil {
			if errors.Is(err, errExpansion) {
				return e.failLaunch(ctx, t, *found, err)
			}
			// Falha passageira: pausada, e a próxima rodada tenta de novo.
			if perr := e.g.post(ctx, found.CampaignID, url.Values{"status": {"PAUSED"}}, nil); perr != nil {
				err = errors.Join(err, fmt.Errorf("e a campanha %s não pausou: %v", found.CampaignID, perr))
			}
			return err
		}
		e.app.adLog(fmt.Sprintf("reaproveitada %s: campanha %s já estava no Meta, sem registro no painel", t.ID, found.CampaignID))
		if err := e.markStarted(ctx, t, *found, foundEnd); err != nil {
			return err
		}
		e.app.adLog(fmt.Sprintf("no ar %s campanha %s conjunto %s %d anúncios até %s", t.ID, found.CampaignID, found.AdSetID, len(found.Ads), foundEnd.In(saoPaulo).Format("02/01 15:04")))
		return nil
	}
	meta := adtestq.Meta{}
	endsAt, err := e.create(ctx, t, &meta)
	if err != nil {
		return e.failLaunch(ctx, t, meta, err)
	}
	if err := e.markStarted(ctx, t, meta, endsAt); err != nil {
		return err
	}
	e.app.adLog(fmt.Sprintf("no ar %s campanha %s conjunto %s %d anúncios até %s", t.ID, meta.CampaignID, meta.AdSetID, len(meta.Ads), endsAt.In(saoPaulo).Format("02/01 15:04")))
	live := fmt.Sprintf("%s, %s, %d criativos, %s até %s.", objectiveLabel[t.Objective], audienceLabel[t.Audience], len(meta.Ads), reais(t.BudgetCents), endsAt.In(saoPaulo).Format("02/01 15:04"))
	for _, r := range meta.Refused {
		live += "\nFicou de fora, o Meta recusou: " + refusedLine(t, r)
		e.app.adLog(fmt.Sprintf("recusado %s: %s", t.ID, refusedLine(t, r)))
	}
	e.notify(ctx, "Teste de anúncio no ar", "default", "rocket", live)
	return nil
}

// failLaunch pausa a campanha do teste que não subiu, registra a falha no painel
// e avisa o dono.
func (e *executor) failLaunch(ctx context.Context, t adtestq.Test, meta adtestq.Meta, err error) error {
	if meta.CampaignID != "" {
		if perr := e.g.post(ctx, meta.CampaignID, url.Values{"status": {"PAUSED"}}, nil); perr != nil {
			err = fmt.Errorf("%v (e a campanha %s não pausou: %v)", err, meta.CampaignID, perr)
		}
	}
	e.app.adLog(fmt.Sprintf("falhou ao subir %s: %v", t.ID, err))
	var failedMeta *adtestq.Meta
	if meta.CampaignID != "" {
		failedMeta = &meta
	}
	if cerr := e.app.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/failed", map[string]any{"error": err.Error(), "meta": failedMeta}, nil); cerr != nil {
		return errors.Join(err, cerr)
	}
	e.notify(ctx, "Teste de anúncio não subiu", "high", "warning", fmt.Sprintf("%s %s: %v. Nada foi gasto além do que o Meta mostrar na campanha.", objectiveLabel[t.Objective], reais(t.BudgetCents), err))
	return err
}

func (e *executor) create(ctx context.Context, t adtestq.Test, meta *adtestq.Meta) (time.Time, error) {
	for _, c := range t.Creatives {
		if c.Kind == "post" {
			continue // the post lives on Instagram; it is checked again when its ad is made
		}
		got, err := hashFile(c.Path)
		if err != nil {
			return time.Time{}, err
		}
		if got.SHA256 != c.SHA256 {
			return time.Time{}, fmt.Errorf("%s mudou depois da aprovação", filepath.Base(c.Path))
		}
	}
	if t.Objective == "vendas" && e.g.cfg.PixelID == "" {
		return time.Time{}, errors.New("META_PIXEL não definido em anuncios.env: teste de vendas precisa do Pixel")
	}
	targeting, err := e.targeting(ctx, t.Audience)
	if err != nil {
		return time.Time{}, err
	}
	act := e.g.cfg.Account
	objective, goal, destination := "OUTCOME_TRAFFIC", "PROFILE_VISIT", "INSTAGRAM_PROFILE"
	promoted := map[string]string{"page_id": e.g.cfg.PageID}
	switch t.Objective {
	case "vendas":
		objective, goal, destination = "OUTCOME_SALES", "OFFSITE_CONVERSIONS", "WEBSITE"
		promoted = map[string]string{"pixel_id": e.g.cfg.PixelID, "custom_event_type": pixelEventType[t.Event]}
	case "mensagens":
		// Click to WhatsApp (Marketing API): engagement campaign, ad set sending to
		// WhatsApp and optimizing conversations; the Page must have the store's
		// WhatsApp number linked.
		objective, goal, destination = "OUTCOME_ENGAGEMENT", "CONVERSATIONS", "WHATSAPP"
		if e.g.cfg.WhatsApp != "" {
			promoted["whatsapp_phone_number"] = e.g.cfg.WhatsApp
		}
	}
	var created struct {
		ID string `json:"id"`
	}
	name := campaignName(t)
	if err := e.g.post(ctx, act+"/campaigns", url.Values{
		"name": {name}, "objective": {objective}, "status": {"PAUSED"},
		"special_ad_categories": {"[]"}, "is_adset_budget_sharing_enabled": {"false"},
	}, &created); err != nil {
		return time.Time{}, err
	}
	meta.CampaignID = created.ID
	start := e.app.now().Add(launchDelay).Truncate(time.Minute)
	endsAt := testEnd(t, start)
	if err := e.g.post(ctx, act+"/adsets", url.Values{
		"name": {name}, "campaign_id": {meta.CampaignID}, "status": {"PAUSED"},
		"lifetime_budget": {strconv.FormatInt(t.BudgetCents, 10)},
		"start_time":      {start.In(saoPaulo).Format(time.RFC3339)}, "end_time": {endsAt.In(saoPaulo).Format(time.RFC3339)},
		"billing_event": {"IMPRESSIONS"}, "bid_strategy": {"LOWEST_COST_WITHOUT_CAP"},
		"optimization_goal": {goal}, "destination_type": {destination},
		"promoted_object": {jsonParam(promoted)}, "targeting": {jsonParam(targeting)},
	}, &created); err != nil {
		return time.Time{}, err
	}
	meta.AdSetID = created.ID
	for i, c := range t.Creatives {
		creativeID, err := e.creative(ctx, t, i, c)
		if err == nil {
			err = e.g.post(ctx, act+"/ads", url.Values{
				"name": {fmt.Sprintf("%s %d %s", t.ID, i+1, c.Hook)}, "adset_id": {meta.AdSetID},
				"creative": {jsonParam(map[string]string{"creative_id": creativeID})}, "status": {"PAUSED"},
			}, &created)
		}
		if err != nil {
			if c.Kind != "post" {
				return time.Time{}, fmt.Errorf("criativo %d: %w", i+1, err)
			}
			// A post Meta will not run (licensed music, a filter, a deleted post)
			// is left out; the test still goes live if enough creatives remain.
			meta.Refused = append(meta.Refused, adtestq.Refused{Creative: i, Reason: err.Error()})
			continue
		}
		meta.Ads = append(meta.Ads, adtestq.MetaAd{ID: created.ID, Creative: i})
	}
	if len(meta.Refused) > 0 && len(meta.Ads) < adtestq.MinCreatives {
		lines := make([]string, len(meta.Refused))
		for i, r := range meta.Refused {
			lines[i] = refusedLine(t, r)
		}
		return time.Time{}, fmt.Errorf("o Meta recusou %s; sobraram %d criativos e o mínimo é %d, então o teste não subiu", strings.Join(lines, "; "), len(meta.Ads), adtestq.MinCreatives)
	}
	if err := e.activate(ctx, t, *meta); err != nil {
		return time.Time{}, err
	}
	return endsAt, nil
}

func (e *executor) targeting(ctx context.Context, audience string) (map[string]any, error) {
	base := map[string]any{"age_min": audienceMinAge, "age_max": audienceMaxAge}
	for k, v := range placements {
		base[k] = v
	}
	if env, ok := customAudienceEnv[audience]; ok {
		include, exclude := e.g.cfg.customAudience(audience)
		// Nunca cai para um público aberto: sem os públicos, o teste não sobe.
		if len(include) == 0 {
			return nil, fmt.Errorf("público %s sem %s em anuncios.env: crie o público no Meta e ponha o id lá", audience, env)
		}
		base["geo_locations"] = map[string]any{"countries": []string{"BR"}}
		base["custom_audiences"] = audienceRefs(include)
		if len(exclude) > 0 {
			base["excluded_custom_audiences"] = audienceRefs(exclude)
		}
		base["targeting_relaxation_types"] = noExpansion()
		base["targeting_automation"] = map[string]int{"advantage_audience": 0}
		return base, nil
	}
	if audience == "aberto" {
		// Público aberto: Brasil inteiro, sem interesse, e o Meta escolhe quem vê
		// (Advantage+ público); idade e posicionamentos seguem os da base.
		base["geo_locations"] = map[string]any{"countries": []string{"BR"}}
		base["targeting_automation"] = map[string]int{"advantage_audience": 1}
		return base, nil
	}
	if audience == "goiania" {
		base["geo_locations"] = map[string]any{"custom_locations": []map[string]any{{
			"latitude": storeLatitude, "longitude": storeLongitude, "radius": storeRadiusKm, "distance_unit": "kilometer",
		}}}
		base["targeting_automation"] = map[string]int{"advantage_audience": 0}
		return base, nil
	}
	base["geo_locations"] = map[string]any{"countries": []string{"BR"}}
	var interests []map[string]string
	for _, q := range brazilInterests {
		var found struct {
			Data []struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"data"`
		}
		if err := e.g.get(ctx, "search", url.Values{"type": {"adinterest"}, "q": {q}, "limit": {"1"}}, &found); err != nil {
			return nil, err
		}
		if len(found.Data) > 0 {
			interests = append(interests, map[string]string{"id": found.Data[0].ID, "name": found.Data[0].Name})
		}
	}
	if len(interests) == 0 {
		base["targeting_automation"] = map[string]int{"advantage_audience": 1}
		return base, nil
	}
	base["flexible_spec"] = []map[string]any{{"interests": interests}}
	base["targeting_automation"] = map[string]int{"advantage_audience": 0}
	return base, nil
}

// customAudienceEnv is the anuncios.env key that must hold the Meta audience id
// for each audience built from custom audiences. Without it, nothing goes live.
var customAudienceEnv = map[string]string{
	"remarketing": "META_PUBLICO_REMARKETING",
	"semelhante":  "META_PUBLICO_SEMELHANTE",
	"clientes":    "META_PUBLICO_COMPRADORES",
}

// customAudience returns who gets the ad and who is left out. Buyers are left
// out of remarketing and semelhante, and are the audience itself in clientes.
func (c metaConfig) customAudience(audience string) (include, exclude []string) {
	switch audience {
	case "remarketing":
		return c.Remarketing, c.Buyers
	case "semelhante":
		return c.Lookalike, c.Buyers
	case "clientes":
		return c.Buyers, nil
	}
	return nil, nil
}

func audienceRefs(ids []string) []map[string]string {
	refs := make([]map[string]string, len(ids))
	for i, id := range ids {
		refs[i] = map[string]string{"id": id}
	}
	return refs
}

func (e *executor) imageHash(ctx context.Context, file string) (string, error) {
	var res struct {
		Images map[string]struct {
			Hash string `json:"hash"`
		} `json:"images"`
	}
	if err := e.g.upload(ctx, e.g.cfg.Account+"/adimages", "filename", file, url.Values{}, &res); err != nil {
		return "", err
	}
	for _, img := range res.Images {
		if img.Hash != "" {
			return img.Hash, nil
		}
	}
	return "", errors.New("Meta não devolveu o hash da imagem")
}

func (e *executor) video(ctx context.Context, t adtestq.Test, index int, file string) (string, error) {
	var created struct {
		ID string `json:"id"`
	}
	if err := e.g.upload(ctx, e.g.cfg.Account+"/advideos", "source", file, url.Values{"name": {fmt.Sprintf("%s %d", t.ID, index+1)}}, &created); err != nil {
		return "", err
	}
	deadline := time.Now().Add(e.pollMax)
	for {
		var st struct {
			Status struct {
				VideoStatus string `json:"video_status"`
			} `json:"status"`
		}
		if err := e.g.get(ctx, created.ID, url.Values{"fields": {"status"}}, &st); err != nil {
			return "", err
		}
		switch st.Status.VideoStatus {
		case "ready":
			return created.ID, nil
		case "error":
			return "", errors.New("o Meta não conseguiu processar o vídeo")
		}
		if time.Now().After(deadline) {
			return "", errors.New("o vídeo não ficou pronto no Meta a tempo: tento de novo só se o Social propuser outra vez")
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(e.pollEvery):
		}
	}
}

func (e *executor) creative(ctx context.Context, t adtestq.Test, index int, c adtestq.Creative) (string, error) {
	cta := map[string]any{"type": "VIEW_INSTAGRAM_PROFILE", "value": map[string]string{"link": "https://www.instagram.com/" + e.g.cfg.IGUsername}}
	link := "https://www.instagram.com/" + e.g.cfg.IGUsername
	switch t.Objective {
	case "vendas":
		link = t.Link
		if c.Link != "" {
			link = c.Link // this ad's own product page
		}
		cta = map[string]any{"type": "SHOP_NOW", "value": map[string]string{"link": link}}
	case "mensagens":
		link = "https://api.whatsapp.com/send"
		cta = map[string]any{"type": "WHATSAPP_MESSAGE", "value": map[string]string{"app_destination": "WHATSAPP"}}
	}
	if c.Kind == "post" {
		return e.postCreative(ctx, t, index, c, cta)
	}
	spec := map[string]any{"page_id": e.g.cfg.PageID, "instagram_user_id": e.g.cfg.IGUserID}
	if c.Kind == "video" {
		hash, err := e.imageHash(ctx, c.Thumb)
		if err != nil {
			return "", err
		}
		videoID, err := e.video(ctx, t, index, c.Path)
		if err != nil {
			return "", err
		}
		data := map[string]any{"video_id": videoID, "image_hash": hash, "message": c.Text, "call_to_action": cta}
		if c.Headline != "" {
			data["title"] = c.Headline
		}
		spec["video_data"] = data
	} else {
		hash, err := e.imageHash(ctx, c.Path)
		if err != nil {
			return "", err
		}
		data := map[string]any{"image_hash": hash, "link": link, "message": c.Text, "call_to_action": cta}
		if c.Headline != "" {
			data["name"] = c.Headline
		}
		spec["link_data"] = data
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := e.g.post(ctx, e.g.cfg.Account+"/adcreatives", url.Values{
		"name": {fmt.Sprintf("%s %d %s", t.ID, index+1, c.Hook)}, "object_story_spec": {jsonParam(spec)},
	}, &created); err != nil {
		return "", err
	}
	return created.ID, nil
}

type adResult struct {
	index     int
	spend     float64
	results   float64
	purchases float64
	// judged is what the automatic cut counts: in a vendas test optimizing for
	// checkout (or cart), always that event, even when the summary falls back to
	// page views because nobody reached it yet.
	judged float64
	// visits and clicks only choose which ads stay on when every ad that is left
	// would be cut; they are never what an ad is cut by in a checkout test.
	visits float64
	clicks float64
}

// pixelEventType is the Pixel event a vendas test optimizes for.
var pixelEventType = map[string]string{"": "PURCHASE", "compra": "PURCHASE", "checkout": "INITIATED_CHECKOUT", "carrinho": "ADD_TO_CART"}

func purchasesOf(r insightRow) float64 {
	return r.action("omni_purchase", "offsite_conversion.fb_pixel_purchase")
}

// measureTest is measure, but a vendas test optimizing for checkout or cart is
// judged by that event (purchases are still counted apart, for the summary).
func measureTest(t adtestq.Test, rows []insightRow) (string, func(insightRow) float64) {
	if t.Objective == "vendas" && (t.Event == "checkout" || t.Event == "carrinho") {
		metric, types := "checkouts iniciados", []string{"omni_initiated_checkout", "offsite_conversion.fb_pixel_initiate_checkout"}
		if t.Event == "carrinho" {
			metric, types = "adições ao carrinho", []string{"omni_add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"}
		}
		count := func(r insightRow) float64 { return r.action(types...) }
		for _, r := range rows {
			if count(r) > 0 {
				return metric, count
			}
		}
	}
	return measure(t.Objective, rows)
}

// cutMeasure is what the automatic cut judges a test by: the event a vendas
// test optimizes for (checkout or cart), with no fallback, so an ad is never cut
// for page views while the test is asking Meta for checkouts; otherwise the
// same metric as the summary.
func cutMeasure(t adtestq.Test, rows []insightRow) (string, func(insightRow) float64) {
	if t.Objective == "vendas" {
		switch t.Event {
		case "checkout":
			return "checkout iniciado", func(r insightRow) float64 {
				return r.action("omni_initiated_checkout", "offsite_conversion.fb_pixel_initiate_checkout")
			}
		case "carrinho":
			return "adição ao carrinho", func(r insightRow) float64 {
				return r.action("omni_add_to_cart", "offsite_conversion.fb_pixel_add_to_cart")
			}
		}
	}
	return measureTest(t, rows)
}

func (r adResult) judgedCost() float64 {
	if r.judged == 0 {
		return 0
	}
	return r.spend / r.judged
}

func (r adResult) cost() float64 {
	if r.results == 0 {
		return 0
	}
	return r.spend / r.results
}

type insightRow struct {
	AdID             string `json:"ad_id"`
	Spend            string `json:"spend"`
	Clicks           string `json:"clicks"`
	InlineLinkClicks string `json:"inline_link_clicks"`
	Actions          []struct {
		Type  string `json:"action_type"`
		Value string `json:"value"`
	} `json:"actions"`
}

func number(s string) float64 {
	v, _ := strconv.ParseFloat(s, 64)
	return v
}

func (row insightRow) action(types ...string) float64 {
	for _, want := range types {
		for _, a := range row.Actions {
			if a.Type == want {
				return number(a.Value)
			}
		}
	}
	return 0
}

func measure(objective string, rows []insightRow) (string, func(insightRow) float64) {
	clicks := func(r insightRow) float64 { return max(number(r.InlineLinkClicks), number(r.Clicks)) }
	if objective == "seguidores" {
		return "visitas ao perfil", clicks
	}
	if objective == "mensagens" {
		conversations := func(r insightRow) float64 {
			return r.action("onsite_conversion.messaging_conversation_started_7d")
		}
		for _, r := range rows {
			if conversations(r) > 0 {
				return "conversas iniciadas", conversations
			}
		}
		return "cliques", clicks
	}
	purchases := func(r insightRow) float64 { return r.action("omni_purchase", "offsite_conversion.fb_pixel_purchase") }
	pages := func(r insightRow) float64 { return r.action("landing_page_view") }
	for _, r := range rows {
		if purchases(r) > 0 {
			return "compras", purchases
		}
	}
	for _, r := range rows {
		if pages(r) > 0 {
			return "visitas à página", pages
		}
	}
	return "cliques", clicks
}

func (e *executor) review(ctx context.Context, t adtestq.Test) error {
	if t.Meta == nil {
		return errors.New("teste no ar sem ids do Meta")
	}
	var res struct {
		Data []insightRow `json:"data"`
	}
	if err := e.g.get(ctx, t.Meta.AdSetID+"/insights", url.Values{
		"level": {"ad"}, "date_preset": {"maximum"}, "fields": {"ad_id,spend,clicks,inline_link_clicks,actions"},
	}, &res); err != nil {
		return err
	}
	// Campanha pausada no Meta por alguém = teste trocado: encerra agora, e no teto
	// passa a contar só o que gastou (não a verba inteira até a data de fim).
	stopped, err := e.campaignStopped(ctx, t)
	if err != nil {
		return err
	}
	metric, count := measureTest(t, res.Data)
	cutMetric, cutCount := cutMeasure(t, res.Data)
	byAd := map[string]insightRow{}
	for _, r := range res.Data {
		byAd[r.AdID] = r
	}
	results := make([]adResult, len(t.Meta.Ads))
	for i, ad := range t.Meta.Ads {
		r := byAd[ad.ID]
		results[i] = adResult{
			index: i, spend: number(r.Spend), results: count(r), purchases: purchasesOf(r), judged: cutCount(r),
			visits: r.action("landing_page_view"), clicks: max(number(r.InlineLinkClicks), number(r.Clicks)),
		}
	}
	meta := *t.Meta
	meta.Ads = append([]adtestq.MetaAd(nil), t.Meta.Ads...)
	changed := meta.Metric != metric || meta.CutMetric != cutMetric
	meta.Metric, meta.CutMetric = metric, cutMetric
	for i, r := range results {
		if meta.Ads[i].Spend != r.spend || meta.Ads[i].Results != r.results || meta.Ads[i].Judged != r.judged {
			meta.Ads[i].Spend, meta.Ads[i].Results, meta.Ads[i].Judged = r.spend, r.results, r.judged
			changed = true
		}
	}
	var paused, added []string
	if !stopped {
		if e.app.liveSwapOn() {
			paused = e.applyPauseAsks(ctx, t, &meta)
		}
		if !t.NoAdCut {
			paused = append(paused, e.pauseLosers(ctx, &meta, results, cutMetric, adtestq.CutFloor(t))...)
		}
		if e.app.liveSwapOn() || t.Consolidated {
			// Na consolidada, os criativos novos de cada semana sobem por aqui.
			added = e.addPending(ctx, t, &meta)
			for len(results) < len(meta.Ads) {
				results = append(results, adResult{index: len(results)})
			}
		}
	}
	if changed || len(paused) > 0 || len(added) > 0 {
		// Keeps each ad's numbers on the panel, so testes_anuncio shows them per post.
		if err := e.app.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/meta", meta, nil); err != nil {
			return err
		}
	}
	if len(paused) > 0 {
		for _, line := range paused {
			e.app.adLog(fmt.Sprintf("pausado %s: %s", t.ID, line))
		}
		e.notify(ctx, "Criativo pausado", "default", "pause_button", strings.Join(paused, "\n"))
	}
	if len(added) > 0 {
		e.notify(ctx, "Criativo novo no teste", "default", "new", strings.Join(added, "\n"))
	}
	if !stopped && e.app.now().Before(t.EndsAt.Add(finishGrace)) {
		return nil
	}
	var spent float64
	for _, r := range results {
		spent += r.spend
	}
	if t.Consolidated {
		// O conjunto vem de semanas anteriores: o gasto desta semana é o do conjunto
		// menos o que ele já tinha quando ela começou.
		var total float64
		for _, r := range res.Data {
			total += number(r.Spend)
		}
		spent = max(0, total-float64(meta.BaseSpentCents)/100)
	}
	summary := summarizeSpent(t, meta, results, metric, spent)
	if stopped && e.app.now().Before(t.EndsAt) {
		summary += "\nEncerrado antes do fim: a campanha foi pausada no Meta em " + e.app.now().In(saoPaulo).Format("02/01 15:04") + ". No teto da semana conta só o gasto real."
	}
	spentCents := int64(math.Round(spent * 100))
	if err := e.app.call(ctx, http.MethodPost, "/api/adtests/"+url.PathEscape(t.ID)+"/finished", map[string]any{"summary": summary, "spentCents": spentCents}, nil); err != nil {
		return err
	}
	e.app.adLog(fmt.Sprintf("terminado %s: %s", t.ID, strings.ReplaceAll(summary, "\n", " | ")))
	e.notify(ctx, "Teste de anúncio terminou", "default", "trophy", summary)
	return nil
}

// pauseLosers pauses the ads that lost, judged by the cut metric (see
// cutMeasure). Nothing is cut before spending the test's floor (Jairo,
// 10/12/2026: about R$ 50 without a checkout). Past the floor, an ad loses when
// it has no result, even if no other ad has one yet, or when it costs more than
// twice the best ad that also spent the floor (the "double" rule only compares
// ads that both passed it). At least minActiveAds stay on: the ads still under
// the floor are never cut, and when the losers would leave fewer, the losers
// that stay are those with results, then the cheapest per page view (or click).
func (e *executor) pauseLosers(ctx context.Context, meta *adtestq.Meta, results []adResult, metric string, floorCents int64) []string {
	floor := float64(floorCents) / 100
	active := 0
	best := 0.0
	for i, r := range results {
		if meta.Ads[i].Paused {
			continue
		}
		active++
		if r.spend >= floor && r.judged > 0 && (best == 0 || r.judgedCost() < best) {
			best = r.judgedCost()
		}
	}
	var losers []adResult
	for i, r := range results {
		if meta.Ads[i].Paused || r.spend < floor {
			continue
		}
		if r.judged == 0 || r.judgedCost() > pauseRatio*best {
			losers = append(losers, r)
		}
	}
	// Worst first: no result before an expensive one; among those without a
	// result, the dearest per page view (then per click); among the expensive, the
	// dearest per result.
	sort.SliceStable(losers, func(i, j int) bool {
		a, b := losers[i], losers[j]
		if (a.judged == 0) != (b.judged == 0) {
			return a.judged == 0
		}
		if a.judged > 0 {
			return a.judgedCost() > b.judgedCost()
		}
		return worseReach(a, b)
	})
	var lines []string
	for _, r := range losers {
		if active <= minActiveAds {
			break
		}
		ad := &meta.Ads[r.index]
		if err := e.g.post(ctx, ad.ID, url.Values{"status": {"PAUSED"}}, nil); err != nil {
			e.app.adLog(fmt.Sprintf("não pausou %s: %v", ad.ID, err))
			continue
		}
		reason := fmt.Sprintf("R$ %.2f gastos sem %s (piso do corte: R$ %.2f)", r.spend, metric, floor)
		if r.judged > 0 {
			reason = fmt.Sprintf("R$ %.2f por resultado (%s), mais que o dobro do melhor (R$ %.2f); os dois passaram do piso de R$ %.2f", r.judgedCost(), metric, best, floor)
		}
		ad.Paused = true
		ad.Reason = reason
		active--
		lines = append(lines, fmt.Sprintf("criativo %d: %s", r.index+1, reason))
	}
	return lines
}

// worseReach says whether a reached people at a higher cost than b: per page
// view, then per click; an ad with none of them is the worst.
func worseReach(a, b adResult) bool {
	per := func(spend, n float64) float64 {
		if n == 0 {
			return math.Inf(1)
		}
		return spend / n
	}
	if va, vb := per(a.spend, a.visits), per(b.spend, b.visits); va != vb {
		return va > vb
	}
	return per(a.spend, a.clicks) > per(b.spend, b.clicks)
}

func summarize(t adtestq.Test, meta adtestq.Meta, results []adResult, metric string) string {
	var spent float64
	for _, r := range results {
		spent += r.spend
	}
	return summarizeSpent(t, meta, results, metric, spent)
}

// summarizeSpent is summarize with the test's own spend given (in a consolidated
// week, the ad set's spend since the week began, not the ads' running totals).
func summarizeSpent(t adtestq.Test, meta adtestq.Meta, results []adResult, metric string, spent float64) string {
	var b strings.Builder
	winner := -1
	for i, r := range results {
		if r.results > 0 && (winner < 0 || r.cost() < results[winner].cost()) {
			winner = i
		}
	}
	fmt.Fprintf(&b, "%s, %s: R$ %.2f gastos de %s, medido em %s.", objectiveLabel[t.Objective], audienceLabel[t.Audience], spent, reais(t.BudgetCents), metric)
	for i, r := range results {
		c := t.Creatives[meta.Ads[i].Creative]
		state := ""
		if meta.Ads[i].Paused {
			state = " (pausado)"
		}
		cost := "sem resultado"
		if r.results > 0 {
			cost = fmt.Sprintf("R$ %.2f cada", r.cost())
		}
		if c.Permalink != "" {
			state = " (" + c.Permalink + ")" + state
		}
		fmt.Fprintf(&b, "\n%d. %s%s: R$ %.2f, %.0f %s, %s", i+1, c.Hook, state, r.spend, r.results, metric, cost)
	}
	if t.Objective == "vendas" && metric != "compras" {
		var bought float64
		for _, r := range results {
			bought += r.purchases
		}
		if bought > 0 {
			fmt.Fprintf(&b, "\nCompras: %.0f, R$ %.2f por compra.", bought, spent/bought)
		} else {
			b.WriteString("\nCompras: nenhuma.")
		}
	}
	for _, r := range meta.Refused {
		fmt.Fprintf(&b, "\nFicou de fora, o Meta recusou: %s", refusedLine(t, r))
	}
	if winner >= 0 {
		fmt.Fprintf(&b, "\nVencedor: %d. %s.", winner+1, t.Creatives[meta.Ads[winner].Creative].Hook)
	} else {
		b.WriteString("\nSem vencedor: nenhum criativo trouxe resultado.")
	}
	return b.String()
}

func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}
