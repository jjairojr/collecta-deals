package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/publishq"
)

//go:embed instructions.md
var instructions string

const serverInstructions = "Fila de publicação da Collecta TCG. O Social Collecta usa criar_peca, pedir_aprovacao, situacao, propor_teste e testes_anuncio; o Estrategista só situacao e testes_anuncio; o Tráfego, na troca diária, usa testes_anuncio, adicionar_criativo (criativo com registro da Revisão num teste no ar) e pausar_criativo (pausa 1 anúncio, deixando pelo menos 1 ativo), as duas só com a chave da troca ligada. O Publicador Collecta começa toda rodada pela ferramenta inicio, que traz as regras completas: leia inteiras e siga todas. No Instagram nada é postado sem aprovação do dono: pelo chat do CEO Collecta quando a aprovação pelo chat está ligada (o CEO usa esperando_jairo e aprovar_pelo_chat), senão pelo celular; no TikTok só vai a mesma peça de um post do Instagram já aprovado pelo Jairo no chat (pedir_aprovacao com do_instagram), e ela sai aprovada."

const (
	captionMax     = 2200
	hashtagMax     = 30
	fileMax        = 250 << 20
	attachMax      = 2 << 20
	scheduleAhead  = 14 * 24 * time.Hour
	scheduleSlack  = 10 * time.Minute
	carouselMin    = 2
	carouselMax    = 10
	tiktokPhotoMax = 35
	pushCaption    = 900
)

var (
	saoPaulo   = mustLocation("America/Sao_Paulo")
	videoExt   = map[string]bool{".mp4": true, ".mov": true}
	imageExt   = map[string]bool{".jpg": true, ".jpeg": true, ".png": true}
	linkHosts  = map[string][]string{"instagram": {"instagram.com"}, "tiktok": {"tiktok.com"}}
	timeLayout = []string{time.RFC3339, "2006-01-02T15:04", "2006-01-02 15:04"}
)

func mustLocation(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return loc
}

type app struct {
	cfg       config
	client    *http.Client
	now       func() time.Time
	render    renderFunc
	slideshow slideshowFunc
	renderMu  sync.Mutex
	feedMu    sync.Mutex
	feed      feedCache
	tcgMu     sync.Mutex
	tcgCache  map[string]tcgCache
}

func newApp(cfg config, client *http.Client, now func() time.Time) *app {
	return &app{cfg: cfg, client: client, now: now, render: nodeRender(cfg.Node, cfg.MotionDir), tcgCache: map[string]tcgCache{}}
}

func (a *app) server() *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{Name: "collecta-publicar", Version: "1.0.0"}, &mcp.ServerOptions{Instructions: serverInstructions})
	mcp.AddTool(s, &mcp.Tool{
		Name:        "pedir_aprovacao",
		Description: "Só para o Social Collecta. Manda uma peça pronta para a fila do Publicador: canal (instagram ou tiktok), formato (instagram: reels, post, carrossel ou teste; tiktok: video), os arquivos (caminho completo dentro de store/), a legenda final e quando postar. Instagram só sai depois que o dono aprova: pelo chat do CEO Collecta (a saída traz o código para levar a ele) ou pelo lote de posts da semana que ele aprovou numa frase (a saída traz aprovado_pelo_lote) ou, com o chat desligado, pelo celular. TikTok (decisão do Jairo de 24/11/2026): só a mesma peça de um post do Instagram que ele já aprovou pelo chat, com do_instagram = o código desse post; a ferramenta monta o vídeo com os mesmos arquivos e a mesma legenda e ele sai aprovado. Reels de teste (instagram teste) sai aprovado e o dono só recebe o aviso.",
	}, a.toolRequest)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "situacao",
		Description: "Para o Social e o Estrategista. Só leitura: as publicações dos últimos 7 dias e as que estão para sair, com a situação de cada uma (esperando o dono, aprovada, rejeitada, publicada com link, falhou com motivo).",
	}, a.toolStatus)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "inicio",
		Description: "Só para o Publicador Collecta. Chame primeiro em toda rodada: devolve a hora em Goiânia, a versão e o texto completo das regras.",
	}, a.toolStart)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "aprovados",
		Description: "Só para o Publicador Collecta. Lista as publicações aprovadas pelo dono que já chegaram no horário, com os arquivos copiados para a pasta de aprovados (os únicos que podem ser enviados no navegador) e a legenda exata.",
	}, a.toolApproved)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "reservar",
		Description: "Só para o Publicador Collecta. Chame logo antes de abrir o Instagram ou o TikTok para cada item: reserva o item na fila. postar = false quer dizer que ele já foi publicado (por exemplo, à mão) ou outra pessoa está postando agora: não poste e siga para o próximo.",
	}, a.toolReserve)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "publicado",
		Description: "Só para o Publicador Collecta. Registra que a publicação saiu, com o link do post no Instagram ou no TikTok, e avisa o dono.",
	}, a.toolPublished)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "falhou",
		Description: "Só para o Publicador Collecta. Registra que a publicação não saiu e avisa o dono. permanente = true só quando tentar de novo não resolve (arquivo recusado pela rede, legenda recusada). Falha passageira volta na próxima rodada, até 3 tentativas.",
	}, a.toolFailed)
	a.addPecaTool(s)
	a.addListaTool(s)
	a.addAdTools(s)
	a.addLiveSwapTools(s)
	a.addChatTools(s)
	return s
}

type requestInput struct {
	Canal       string   `json:"canal" jsonschema:"instagram ou tiktok"`
	Formato     string   `json:"formato" jsonschema:"instagram: reels, post, carrossel ou teste (Reels de teste: só para quem não segue, sai pela API sem aprovação e entra no perfil sozinho se for bem); tiktok: video"`
	Arquivos    []string `json:"arquivos" jsonschema:"caminhos completos dos arquivos, na ordem do post (ex.: /Users/jjairo/Documents/www/collecta-app/store/motion/out/collecta-tcg-loja-feed.mp4)"`
	Legenda     string   `json:"legenda" jsonschema:"a legenda final, exatamente como vai ao ar, com hashtags"`
	PublicarEm  string   `json:"publicar_em" jsonschema:"quando postar, horário de Goiânia: 2026-11-06T15:00"`
	Motivo      string   `json:"motivo,omitempty" jsonschema:"uma linha: por que essa peça, para o dono decidir (ex.: ação de hoje do radar)"`
	DoInstagram string   `json:"do_instagram,omitempty" jsonschema:"só no TikTok: o código de 6 letras do post do Instagram que o Jairo aprovou pelo chat; a ferramenta usa os mesmos arquivos e a mesma legenda e ignora arquivos e legenda daqui"`
}

type requestOutput struct {
	ID       string `json:"id"`
	Codigo   string `json:"codigo,omitempty"`
	PeloLote bool   `json:"aprovado_pelo_lote,omitempty"`
	Quando   string `json:"quando"`
	Previa   bool   `json:"previa_no_celular"`
	Proximo  string `json:"proximo"`
	Arquivos int    `json:"arquivos"`
}

func (a *app) toolRequest(ctx context.Context, _ *mcp.CallToolRequest, in requestInput) (*mcp.CallToolResult, requestOutput, error) {
	canal := strings.ToLower(strings.TrimSpace(in.Canal))
	formato := strings.ToLower(strings.TrimSpace(in.Formato))
	if canal == "tiktok" {
		out, err := a.tiktokFromInstagram(ctx, in)
		if err != nil {
			return nil, requestOutput{}, err
		}
		return nil, out, nil
	}
	if !publishq.ValidFormat(canal, formato) {
		return nil, requestOutput{}, fmt.Errorf("canal %q com formato %q não existe: instagram (reels, post, carrossel, teste) ou tiktok (video)", in.Canal, in.Formato)
	}
	if publishq.ViaAPI(canal, formato) && !a.trialsReady() {
		return nil, requestOutput{}, errors.New("Reels de teste está desligado (precisa de META_REELS_TESTE=on e do token do Meta em anuncios.env). Mande a peça só para o TikTok e anote em Pendências do Jairo")
	}
	caption, err := checkCaption(in.Legenda)
	if err != nil {
		return nil, requestOutput{}, err
	}
	when, err := a.parseWhen(in.PublicarEm)
	if err != nil {
		return nil, requestOutput{}, err
	}
	files, err := a.checkFiles(formato, in.Arquivos)
	if err != nil {
		return nil, requestOutput{}, err
	}
	var created publishq.Item
	item := publishq.Item{Channel: canal, Format: formato, Files: files, Caption: caption, PostAt: when, Note: cleanLine(in.Motivo)}
	if err := a.call(ctx, http.MethodPost, "/api/publish", item, &created); err != nil {
		return nil, requestOutput{}, err
	}
	out := requestOutput{ID: created.ID, Quando: when.In(saoPaulo).Format("02/01 15:04"), Arquivos: len(files)}
	if publishq.SelfApproved(canal, formato) {
		if err := a.selfApprove(ctx, created); err != nil {
			return nil, requestOutput{}, fmt.Errorf("pedido %s criado, mas não foi aprovado sozinho: %v", created.ID, err)
		}
		out.Previa = a.tellOwner(ctx, created)
		out.Proximo = "TikTok não espera o dono: já está aprovado e o Publicador posta no horário. Anote o id na seção Peças do seu arquivo do dia e não peça de novo a mesma peça."
		if publishq.ViaAPI(canal, formato) {
			out.Proximo = "Reels de teste não espera o dono: já está aprovado e sai pela API do Instagram no horário (até 30 min depois), só para quem não segue a conta; se for bem, entra no perfil sozinho. Anote o id na seção Peças do seu arquivo do dia e não peça de novo a mesma peça."
		}
		return nil, out, nil
	}
	if _, chat := a.chatApprovers(); chat {
		ticket := a.ticketForPost(created)
		if err := a.saveTicket(ticket); err != nil {
			return nil, requestOutput{}, fmt.Errorf("pedido %s criado, mas não guardei o código de aprovação: %v", created.ID, err)
		}
		out.Codigo = codeOf(created.ID)
		byLote, why, err := a.approveByPostLote(ctx, created, &ticket)
		if err != nil {
			return nil, requestOutput{}, fmt.Errorf("pedido %s criado com o código %s, mas o lote de posts falhou: %v", created.ID, out.Codigo, err)
		}
		if byLote {
			out.PeloLote = true
			out.Proximo = "aprovado pelo lote de posts da semana, sem código: o Publicador posta no horário. Mande ao CEO Collecta, na hora, o código " + out.Codigo + ", a prévia, a legenda e o horário, para ele mostrar ao Jairo e poder tirar da fila. Anote na seção Peças do seu arquivo do dia e não peça de novo a mesma peça."
			return nil, out, nil
		}
		if why != "" {
			why = "fora do lote de posts (" + why + "): "
		}
		out.Proximo = why + "o Jairo decide pelo chat do CEO Collecta, nada vai ao celular. Mande ao CEO Collecta, na hora, o código " + out.Codigo + ", a prévia, a legenda e o horário, para ele mostrar ao Jairo. Anote o id e o código na seção Peças do seu arquivo do dia e não peça de novo a mesma peça."
		return nil, out, nil
	}
	preview, err := a.askOwner(ctx, created)
	if err != nil {
		return nil, requestOutput{}, fmt.Errorf("pedido %s criado, mas o aviso não chegou ao dono: %v", created.ID, err)
	}
	out.Previa = preview
	out.Proximo = "o dono decide pelo celular. Anote o id na seção Peças do seu arquivo do dia e não peça de novo a mesma peça."
	return nil, out, nil
}

func (a *app) trialsReady() bool {
	env, err := readEnvFile(a.cfg.AdsEnv)
	return err == nil && env["META_TOKEN"] != "" && env["META_INSTAGRAM_ID"] != "" && env["META_REELS_TESTE"] == "on"
}

func (a *app) selfApprove(ctx context.Context, it publishq.Item) error {
	q := url.Values{"acao": {"aprovar"}, "t": {it.Token}}
	return a.call(ctx, http.MethodPost, "/api/aprovar/"+url.PathEscape(it.ID)+"?"+q.Encode(), nil, nil)
}

func (a *app) tellOwner(ctx context.Context, it publishq.Item) bool {
	headers := map[string]string{"Title": "TikTok agendado pela Collecta", "Tags": "clapper"}
	if publishq.ViaAPI(it.Channel, it.Format) {
		headers["Title"] = "Reels de teste agendado pela Collecta"
	}
	preview, err := a.pushWithPreview(ctx, headers, ownerBody(it), previewOf(it.Files[0].Path))
	if err != nil {
		a.logLine(fmt.Sprintf("aviso do TikTok %s não chegou: %v", it.ID, err))
	}
	return preview
}

func checkCaption(raw string) (string, error) {
	caption := strings.TrimSpace(raw)
	switch {
	case caption == "":
		return "", errors.New("legenda vazia")
	case utf8.RuneCountInString(caption) > captionMax:
		return "", fmt.Errorf("legenda com %d caracteres: o máximo é %d", utf8.RuneCountInString(caption), captionMax)
	case strings.ContainsAny(caption, "—–"):
		return "", errors.New("legenda com travessão: troque por vírgula, dois-pontos ou quebre a frase")
	case strings.Count(caption, "#") > hashtagMax:
		return "", fmt.Errorf("mais de %d hashtags", hashtagMax)
	}
	return caption, nil
}

func (a *app) parseWhen(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	var when time.Time
	var err error
	for _, layout := range timeLayout {
		when, err = time.ParseInLocation(layout, raw, saoPaulo)
		if err == nil {
			break
		}
	}
	if err != nil {
		return time.Time{}, fmt.Errorf("publicar_em inválido %q: use 2026-11-06T15:00 (horário de Goiânia)", raw)
	}
	now := a.now()
	switch {
	case when.Before(now.Add(-scheduleSlack)):
		return time.Time{}, errors.New("publicar_em já passou: escolha um horário a partir de agora")
	case when.After(now.Add(scheduleAhead)):
		return time.Time{}, errors.New("publicar_em passa de 14 dias: peça mais perto da data")
	}
	return when, nil
}

func (a *app) underRoots(path string) bool {
	for _, root := range a.cfg.MediaRoots {
		if real, err := filepath.EvalSymlinks(root); err == nil {
			root = real
		}
		if path == root || strings.HasPrefix(path, root+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func (a *app) checkFiles(formato string, paths []string) ([]publishq.File, error) {
	switch {
	case formato == "carrossel" && (len(paths) < carouselMin || len(paths) > carouselMax):
		return nil, fmt.Errorf("carrossel leva de %d a %d arquivos", carouselMin, carouselMax)
	case formato == "foto" && (len(paths) < 1 || len(paths) > tiktokPhotoMax):
		return nil, fmt.Errorf("foto do TikTok leva de 1 a %d imagens", tiktokPhotoMax)
	case formato != "carrossel" && formato != "foto" && len(paths) != 1:
		return nil, fmt.Errorf("%s leva exatamente 1 arquivo", formato)
	}
	out := make([]publishq.File, 0, len(paths))
	for _, p := range paths {
		if !filepath.IsAbs(p) {
			return nil, fmt.Errorf("caminho %q precisa ser completo", p)
		}
		real, err := filepath.EvalSymlinks(filepath.Clean(p))
		if err != nil {
			return nil, fmt.Errorf("arquivo %s não existe", filepath.Base(p))
		}
		if !a.underRoots(real) {
			return nil, fmt.Errorf("arquivo %s fora das pastas da loja (%s)", filepath.Base(p), strings.Join(a.cfg.MediaRoots, ", "))
		}
		ext := strings.ToLower(filepath.Ext(real))
		switch formato {
		case "reels", "video", "teste":
			if !videoExt[ext] {
				return nil, fmt.Errorf("%s precisa de vídeo .mp4 ou .mov, veio %s", formato, filepath.Base(real))
			}
		case "post", "foto":
			if !imageExt[ext] {
				return nil, fmt.Errorf("post precisa de imagem .jpg ou .png, veio %s", filepath.Base(real))
			}
		case "carrossel":
			if !imageExt[ext] && !videoExt[ext] {
				return nil, fmt.Errorf("carrossel aceita imagem ou vídeo, veio %s", filepath.Base(real))
			}
		}
		f, err := hashFile(real)
		if err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, nil
}

func hashFile(path string) (publishq.File, error) {
	fh, err := os.Open(path)
	if err != nil {
		return publishq.File{}, fmt.Errorf("não consegui abrir %s: %v", filepath.Base(path), err)
	}
	defer fh.Close()
	info, err := fh.Stat()
	if err != nil {
		return publishq.File{}, err
	}
	if !info.Mode().IsRegular() {
		return publishq.File{}, fmt.Errorf("%s não é um arquivo", filepath.Base(path))
	}
	if info.Size() > fileMax {
		return publishq.File{}, fmt.Errorf("%s tem %d MB: o máximo é %d MB", filepath.Base(path), info.Size()>>20, fileMax>>20)
	}
	sum := sha256.New()
	if _, err := io.Copy(sum, fh); err != nil {
		return publishq.File{}, err
	}
	return publishq.File{Path: path, SHA256: hex.EncodeToString(sum.Sum(nil)), Size: info.Size()}, nil
}

func cleanLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func (a *app) decideURL(it publishq.Item, action string) string {
	q := url.Values{"acao": {action}, "t": {it.Token}}
	return a.cfg.OpdealsURL + "/api/aprovar/" + url.PathEscape(it.ID) + "?" + q.Encode()
}

func ownerBody(it publishq.Item) string {
	caption := it.Caption
	if r := []rune(caption); len(r) > pushCaption {
		caption = string(r[:pushCaption]) + "…"
	}
	names := make([]string, 0, len(it.Files))
	for _, f := range it.Files {
		names = append(names, filepath.Base(f.Path))
	}
	body := fmt.Sprintf("%s %s · %s\nArquivos: %s\n", it.Channel, it.Format, it.PostAt.In(saoPaulo).Format("02/01 15:04"), strings.Join(names, ", "))
	if it.Note != "" {
		body += "Por quê: " + it.Note + "\n"
	}
	return body + "\n" + caption
}

func (a *app) askOwner(ctx context.Context, it publishq.Item) (bool, error) {
	body := ownerBody(it)
	actions := fmt.Sprintf("http, Aprovar, %s, method=POST, clear=true; http, Rejeitar, %s, method=POST, clear=true", a.decideURL(it, "aprovar"), a.decideURL(it, "rejeitar"))
	headers := map[string]string{"Title": "Aprovar post da Collecta", "Actions": actions, "Tags": "camera", "Priority": "high"}
	return a.pushWithPreview(ctx, headers, body, previewOf(it.Files[0].Path))
}

func previewOf(path string) string {
	ext := strings.ToLower(filepath.Ext(path))
	if videoExt[ext] {
		return strings.TrimSuffix(path, filepath.Ext(path)) + "-previa-1.png"
	}
	return path
}

func (a *app) pushWithPreview(ctx context.Context, headers map[string]string, body, preview string) (bool, error) {
	if a.pushAttached(ctx, headers, body, preview) == nil {
		return true, nil
	}
	return false, a.push(ctx, headers, strings.NewReader(body))
}

func (a *app) pushAttached(ctx context.Context, headers map[string]string, body, preview string) error {
	info, err := os.Stat(preview)
	if err != nil {
		return err
	}
	if info.Size() > attachMax {
		return fmt.Errorf("prévia com %d bytes passa do limite do ntfy", info.Size())
	}
	fh, err := os.Open(preview)
	if err != nil {
		return err
	}
	defer fh.Close()
	attached := maps.Clone(headers)
	attached["Filename"] = filepath.Base(preview)
	attached["Message"] = body
	return a.push(ctx, attached, fh)
}

func (a *app) push(ctx context.Context, headers map[string]string, body io.Reader) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, a.cfg.NtfyURL, body)
	if err != nil {
		// O erro de URL do Go traz o endereço inteiro, com o tópico (G1082).
		return errors.New("endereço do ntfy inválido")
	}
	for k, v := range headers {
		req.Header.Set(k, encodeHeader(v))
	}
	resp, err := a.client.Do(req)
	if err != nil {
		// O erro do Go traz o endereço do ntfy, e o tópico é o segredo do aviso (G1082).
		return errors.New("sem conexão com o ntfy")
	}
	resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("ntfy respondeu %d", resp.StatusCode)
	}
	return nil
}

func encodeHeader(v string) string {
	v = strings.ReplaceAll(v, "\n", `\n`)
	for _, r := range v {
		if r > 126 {
			return mime.BEncoding.Encode("UTF-8", v)
		}
	}
	return v
}

func (a *app) call(ctx context.Context, method, path string, body, out any) error {
	var payload io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		payload = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, a.cfg.OpdealsURL+path, payload)
	if err != nil {
		return err
	}
	req.Header.Set("X-Admin-Token", a.cfg.AdminToken)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := a.client.Do(req)
	if err != nil {
		return fmt.Errorf("dashboard fora do ar: %s", redactToken(err.Error()))
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("dashboard respondeu %d em %s: %s", resp.StatusCode, redactToken(path), redactToken(strings.TrimSpace(string(msg))))
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

type noInput struct{}

const statusWindow = 7 * 24 * time.Hour

var statusLabel = map[string]string{
	publishq.StatusPending:    "esperando o dono",
	publishq.StatusApproved:   "aprovada",
	publishq.StatusPublishing: "sendo publicada agora",
	publishq.StatusRejected:   "rejeitada",
	publishq.StatusPublished:  "publicada",
	publishq.StatusFailed:     "falhou",
}

type statusItem struct {
	ID       string `json:"id"`
	Canal    string `json:"canal"`
	Formato  string `json:"formato"`
	Horario  string `json:"horario"`
	Situacao string `json:"situacao"`
	Legenda  string `json:"inicio_da_legenda"`
	Motivo   string `json:"motivo,omitempty"`
	Link     string `json:"link,omitempty"`
	Erro     string `json:"erro,omitempty"`
}

type statusOutput struct {
	Itens []statusItem `json:"itens"`
}

func (a *app) toolStatus(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, statusOutput, error) {
	var list struct {
		Items []publishq.Item `json:"items"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/publish", nil, &list); err != nil {
		return nil, statusOutput{}, err
	}
	out := statusOutput{Itens: []statusItem{}}
	since := a.now().Add(-statusWindow)
	for _, it := range list.Items {
		if it.PostAt.Before(since) {
			continue
		}
		caption := []rune(it.Caption)
		if len(caption) > 80 {
			caption = append(caption[:80], '…')
		}
		out.Itens = append(out.Itens, statusItem{
			ID: it.ID, Canal: it.Channel, Formato: it.Format, Horario: it.PostAt.In(saoPaulo).Format("02/01 15:04"),
			Situacao: statusLabel[it.Status], Legenda: string(caption), Motivo: it.Note, Link: it.Link, Erro: it.Error,
		})
	}
	return nil, out, nil
}

type startOutput struct {
	Agora  string `json:"agora"`
	Versao string `json:"versao_regras"`
	Regras string `json:"regras"`
}

func (a *app) toolStart(_ context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, startOutput, error) {
	sum := sha256.Sum256([]byte(instructions))
	return nil, startOutput{
		Agora:  a.now().In(saoPaulo).Format("02/01/2006 15:04"),
		Versao: hex.EncodeToString(sum[:])[:8],
		Regras: instructions,
	}, nil
}

type readyItem struct {
	ID         string   `json:"id"`
	Canal      string   `json:"canal"`
	Formato    string   `json:"formato"`
	Arquivos   []string `json:"arquivos"`
	Legenda    string   `json:"legenda"`
	Horario    string   `json:"horario"`
	Tentativas int      `json:"tentativas"`
}

type approvedOutput struct {
	Itens      []readyItem `json:"itens"`
	Recusados  []string    `json:"recusados,omitempty"`
	Agendados  int         `json:"agendados_para_depois"`
	Instrucoes string      `json:"proximo"`
}

func (a *app) stageDir(id string) string {
	return filepath.Join(a.cfg.DataDir, "aprovados", id)
}

func (a *app) stage(it publishq.Item) ([]string, error) {
	dir := a.stageDir(it.ID)
	if err := os.RemoveAll(dir); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	out := make([]string, 0, len(it.Files))
	for i, f := range it.Files {
		got, err := hashFile(f.Path)
		if err != nil {
			return nil, err
		}
		if got.SHA256 != f.SHA256 {
			return nil, fmt.Errorf("%s mudou depois da aprovação", filepath.Base(f.Path))
		}
		dst := filepath.Join(dir, fmt.Sprintf("%02d-%s", i+1, filepath.Base(f.Path)))
		if err := copyFile(f.Path, dst); err != nil {
			return nil, err
		}
		out = append(out, dst)
	}
	return out, nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

func (a *app) toolApproved(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, approvedOutput, error) {
	var list struct {
		Items []publishq.Item `json:"items"`
	}
	if err := a.call(ctx, http.MethodGet, "/api/publish?status="+publishq.StatusApproved, nil, &list); err != nil {
		return nil, approvedOutput{}, err
	}
	out := approvedOutput{Itens: []readyItem{}, Instrucoes: "publique um por vez, na ordem, e chame publicado ou falhou para cada um"}
	now := a.now()
	for _, it := range list.Items {
		if publishq.ViaAPI(it.Channel, it.Format) {
			continue
		}
		if it.PostAt.After(now) {
			out.Agendados++
			continue
		}
		paths, err := a.stage(it)
		if err != nil {
			msg := "arquivo recusado antes de postar: " + err.Error()
			if failed, ferr := a.fail(ctx, it.ID, msg, true); ferr != nil && failed.ID == "" {
				return nil, approvedOutput{}, ferr
			}
			out.Recusados = append(out.Recusados, it.ID+": "+msg)
			continue
		}
		out.Itens = append(out.Itens, readyItem{
			ID: it.ID, Canal: it.Channel, Formato: it.Format, Arquivos: paths, Legenda: it.Caption,
			Horario: it.PostAt.In(saoPaulo).Format("02/01 15:04"), Tentativas: it.Attempts,
		})
	}
	return nil, out, nil
}

type publishedInput struct {
	ID   string `json:"id" jsonschema:"id que veio de aprovados"`
	Link string `json:"link" jsonschema:"link do post publicado (https://www.instagram.com/p/... ou /reel/..., https://www.tiktok.com/@.../video/...)"`
}

type reserveInput struct {
	ID string `json:"id" jsonschema:"id que veio de aprovados"`
}

type reserveOutput struct {
	Postar bool   `json:"postar"`
	Motivo string `json:"motivo,omitempty"`
}

// toolReserve claims the item on the dashboard right before posting. A 409 means
// someone already published it or is posting it now (27/11: a manual post and
// the Publicador posted the same Reels a minute apart).
func (a *app) toolReserve(ctx context.Context, _ *mcp.CallToolRequest, in reserveInput) (*mcp.CallToolResult, reserveOutput, error) {
	var it publishq.Item
	err := a.call(ctx, http.MethodPost, "/api/publish/"+url.PathEscape(in.ID)+"/claim", map[string]string{}, &it)
	if err != nil {
		if strings.Contains(err.Error(), "respondeu 409") {
			a.logLine(fmt.Sprintf("reserva recusada %s: já publicado ou sendo postado", in.ID))
			return nil, reserveOutput{Postar: false, Motivo: "já foi publicado ou outra pessoa está postando agora: não poste, siga para o próximo"}, nil
		}
		return nil, reserveOutput{}, err
	}
	a.logLine(fmt.Sprintf("reservado %s %s %s", in.ID, it.Channel, it.Format))
	return nil, reserveOutput{Postar: true}, nil
}

type okOutput struct {
	OK     bool   `json:"ok"`
	Status string `json:"status,omitempty"`
}

func (a *app) channelOf(ctx context.Context, id string) (string, error) {
	// An item being posted was reserved first (reservar), so it is "publishing".
	for _, status := range []string{publishq.StatusPublishing, publishq.StatusApproved} {
		var list struct {
			Items []publishq.Item `json:"items"`
		}
		if err := a.call(ctx, http.MethodGet, "/api/publish?status="+status, nil, &list); err != nil {
			return "", err
		}
		for _, it := range list.Items {
			if it.ID == id {
				return it.Channel, nil
			}
		}
	}
	return "", fmt.Errorf("publicação %s não está aprovada: confira o id em aprovados", id)
}

func validLink(channel, raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || u.Path == "" || u.Path == "/" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, h := range linkHosts[channel] {
		if host == h || strings.HasSuffix(host, "."+h) {
			return true
		}
	}
	return false
}

func (a *app) toolPublished(ctx context.Context, _ *mcp.CallToolRequest, in publishedInput) (*mcp.CallToolResult, okOutput, error) {
	channel, err := a.channelOf(ctx, in.ID)
	if err != nil {
		return nil, okOutput{}, err
	}
	if !validLink(channel, in.Link) {
		return nil, okOutput{}, fmt.Errorf("link %q não é de um post do %s: abra o post publicado e copie o endereço", in.Link, channel)
	}
	var done publishq.Item
	if err := a.call(ctx, http.MethodPost, "/api/publish/"+url.PathEscape(in.ID)+"/published", map[string]string{"link": strings.TrimSpace(in.Link)}, &done); err != nil {
		return nil, okOutput{}, err
	}
	_ = os.RemoveAll(a.stageDir(in.ID))
	a.logLine(fmt.Sprintf("publicado %s %s %s %s", in.ID, done.Channel, done.Format, done.Link))
	msg := fmt.Sprintf("%s %s no ar: %s", done.Channel, done.Format, done.Link)
	if err := a.push(ctx, map[string]string{"Title": "Post publicado", "Click": done.Link, "Tags": "white_check_mark"}, strings.NewReader(msg)); err != nil {
		return nil, okOutput{OK: true, Status: done.Status}, fmt.Errorf("post registrado, mas o aviso não chegou ao dono: %v", err)
	}
	return nil, okOutput{OK: true, Status: done.Status}, nil
}

type failedInput struct {
	ID         string `json:"id" jsonschema:"id que veio de aprovados"`
	Motivo     string `json:"motivo" jsonschema:"o que aconteceu, em uma linha"`
	Permanente bool   `json:"permanente,omitempty" jsonschema:"true só quando tentar de novo não resolve"`
}

func (a *app) fail(ctx context.Context, id, motivo string, permanent bool) (publishq.Item, error) {
	var it publishq.Item
	body := map[string]any{"error": motivo, "permanent": permanent}
	if err := a.call(ctx, http.MethodPost, "/api/publish/"+url.PathEscape(id)+"/failed", body, &it); err != nil {
		return publishq.Item{}, err
	}
	a.logLine(fmt.Sprintf("falhou %s tentativa %d status %s: %s", id, it.Attempts, it.Status, motivo))
	priority, title := "default", "Post não saiu, tento de novo"
	if it.Status == publishq.StatusFailed {
		_ = os.RemoveAll(a.stageDir(id))
		priority, title = "high", "Post não saiu"
	}
	text := fmt.Sprintf("%s %s (%s): %s", it.Channel, it.Format, it.PostAt.In(saoPaulo).Format("02/01 15:04"), motivo)
	if err := a.push(ctx, map[string]string{"Title": title, "Priority": priority, "Tags": "warning"}, strings.NewReader(text)); err != nil {
		return it, fmt.Errorf("falha registrada, mas o aviso não chegou ao dono: %v", err)
	}
	return it, nil
}

func (a *app) toolFailed(ctx context.Context, _ *mcp.CallToolRequest, in failedInput) (*mcp.CallToolResult, okOutput, error) {
	motivo := cleanLine(in.Motivo)
	if strings.TrimSpace(in.ID) == "" || motivo == "" {
		return nil, okOutput{}, errors.New("informe o id e o motivo")
	}
	it, err := a.fail(ctx, in.ID, motivo, in.Permanente)
	if err != nil {
		return nil, okOutput{}, err
	}
	return nil, okOutput{OK: true, Status: it.Status}, nil
}

func (a *app) logLine(line string) {
	f, err := os.OpenFile(filepath.Join(a.cfg.DataDir, "publicacoes.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", a.now().In(saoPaulo).Format("2006-01-02 15:04"), line)
}
