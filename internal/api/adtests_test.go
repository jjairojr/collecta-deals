package api

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/adtestq"
)

const adTestBody = `{"objective":"seguidores","audience":"goiania","budgetCents":30000,"days":4,"creatives":[
{"path":"/x/a.mp4","sha256":"a","size":1,"kind":"video","thumb":"/x/a.png","text":"oi","hook":"preço"},
{"path":"/x/b.png","sha256":"b","size":1,"kind":"imagem","text":"oi","hook":"loja"}]}`

func TestAdTestFlow(t *testing.T) {
	s, _, _ := purchaseServer(t)
	s.adminToken = "segredo"
	// Segunda-feira: os 4 dias de cada teste caem na mesma semana (a verba é
	// repartida por dia entre as semanas que o teste cobre).
	monday := time.Date(2026, 11, 2, 10, 0, 0, 0, time.FixedZone("BRT", -3*60*60))
	s.AdTests = adtestq.NewStoreWithClock(filepath.Join(t.TempDir(), "adtests.json"), func() time.Time { return monday })
	h := s.Handler()
	if rec := call(t, h, http.MethodPost, "/api/adtests", adTestBody, false); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", rec.Code)
	}
	rec := call(t, h, http.MethodPost, "/api/adtests", adTestBody, true)
	if rec.Code != http.StatusOK {
		t.Fatalf("criar = %d %s", rec.Code, rec.Body)
	}
	var created adtestq.Test
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	for i := 2; i <= 3; i++ { // 3 testes de R$ 300 cabem no teto de R$ 900
		if rec := call(t, h, http.MethodPost, "/api/adtests", adTestBody, true); rec.Code != http.StatusOK {
			t.Fatalf("teste %d = %d %s", i, rec.Code, rec.Body)
		}
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests", adTestBody, true); rec.Code != http.StatusConflict {
		t.Fatalf("teto = %d", rec.Code)
	}
	if rec := call(t, h, http.MethodPost, "/api/aprovar-anuncio/"+created.ID+"?acao=aprovar&t=errado", "", false); rec.Code != http.StatusForbidden {
		t.Fatalf("token errado = %d", rec.Code)
	}
	if rec := call(t, h, http.MethodPost, "/api/aprovar-anuncio/"+created.ID+"?acao=aprovar&t="+created.Token, "", false); rec.Code != http.StatusOK {
		t.Fatalf("aprovar = %d %s", rec.Code, rec.Body)
	}
	rec = call(t, h, http.MethodGet, "/api/adtests?status=approved", "", true)
	var list struct {
		Items          []adtestq.Test `json:"items"`
		AvailableCents int64          `json:"availableCents"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Items) != 1 || list.Items[0].Token != "" || list.AvailableCents != adtestq.WeeklyCapCents-90000 {
		t.Fatalf("lista = %+v", list)
	}
	started := `{"meta":{"campaignId":"c","adSetId":"s","ads":[{"id":"a1"}]},"endsAt":"2026-11-10T23:59:00-03:00"}`
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/started", started, true); rec.Code != http.StatusOK {
		t.Fatalf("started = %d %s", rec.Code, rec.Body)
	}
}

func TestAdTestLiveSwapRoutes(t *testing.T) {
	s, _, _ := purchaseServer(t)
	s.adminToken = "segredo"
	s.AdTests = adtestq.NewStore(filepath.Join(t.TempDir(), "adtests.json"))
	h := s.Handler()
	rec := call(t, h, http.MethodPost, "/api/adtests", adTestBody, true)
	var created adtestq.Test
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	newCreative := `{"path":"/x/c.png","sha256":"c","size":1,"kind":"imagem","text":"oi","hook":"novo","review":"Revisão af84d1b1 APROVADO"}`
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/creatives", newCreative, false); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", rec.Code)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/creatives", newCreative, true); rec.Code != http.StatusConflict {
		t.Fatalf("teste fora do ar = %d", rec.Code)
	}
	if _, err := s.AdTests.Decide(created.ID, created.Token, true); err != nil {
		t.Fatal(err)
	}
	started := `{"meta":{"campaignId":"c","adSetId":"s","ads":[{"id":"a1","creative":0},{"id":"a2","creative":1}]},"endsAt":"2026-11-10T23:59:00-03:00"}`
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/started", started, true); rec.Code != http.StatusOK {
		t.Fatalf("started = %d %s", rec.Code, rec.Body)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/creatives", `{"path":"/x/c.png","sha256":"c","size":1,"kind":"imagem","text":"oi","hook":"novo"}`, true); rec.Code != http.StatusBadRequest {
		t.Fatalf("sem Revisão = %d", rec.Code)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/creatives", newCreative, true); rec.Code != http.StatusOK {
		t.Fatalf("criativo = %d %s", rec.Code, rec.Body)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/pause", `{"reason":"perdeu"}`, true); rec.Code != http.StatusBadRequest {
		t.Fatalf("pausa sem criativo = %d", rec.Code)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/pause", `{"creative":0,"reason":"perdeu"}`, true); rec.Code != http.StatusOK {
		t.Fatalf("pausa = %d %s", rec.Code, rec.Body)
	}
	if rec := call(t, h, http.MethodPost, "/api/adtests/"+created.ID+"/pause", `{"creative":1,"reason":"perdeu"}`, true); rec.Code != http.StatusConflict {
		t.Fatalf("último ativo = %d", rec.Code)
	}
}
