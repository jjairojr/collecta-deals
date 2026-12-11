package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/iotest"
	"time"

	"opdeals/internal/expenses"
	"opdeals/internal/trades"
)

func writeHeaders(code, attempt string) map[string]string {
	return map[string]string{"X-Admin-Token": "admin", writeCodeHeader: code, writeAttemptHeader: attempt}
}

func guardFixture(t *testing.T) *checkoutFixture {
	t.Helper()
	f := checkoutServer(t)
	dir := t.TempDir()
	f.s.WritesPath = filepath.Join(dir, "writes.json")
	f.s.expenses = expenses.NewStore(filepath.Join(dir, "expenses.json"), nil)
	return f
}

// restart é o mesmo servidor depois de reiniciar: os dados ficam, a memória não.
func restart(f *checkoutFixture) *checkoutFixture {
	old := f.s
	f.s = &Server{games: old.games, defaultGame: old.defaultGame, adminToken: old.adminToken, expenses: old.expenses, Checkout: old.Checkout, WritesPath: old.WritesPath, PhotoDir: old.PhotoDir}
	return f
}

func holding(t *testing.T, f *checkoutFixture) trades.Trade {
	t.Helper()
	made, err := f.s.games["onepiece"].Trades.Add(trades.Trade{Number: "TS01-001", Name: "Carta Exemplo", Qty: 10, BuyBRL: 10, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	return made
}

func quantities(t *testing.T, f *checkoutFixture) (left, sold int) {
	t.Helper()
	all, err := f.s.games["onepiece"].Trades.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range all {
		if x.Name != "Carta Exemplo" {
			continue
		}
		if x.Status == "sold" {
			sold += x.Qty
		} else {
			left += x.Qty
		}
	}
	return left, sold
}

func messageOf(rec *httptest.ResponseRecorder) string {
	var out struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out.Message
}

func expenseCount(t *testing.T, f *checkoutFixture) int {
	t.Helper()
	all, err := f.s.expenses.List()
	if err != nil {
		t.Fatal(err)
	}
	return len(all)
}

var (
	sale    = map[string]any{"qty": 1, "sellPrice": 20, "sellCurrency": "BRL", "channel": "balcao"}
	expense = map[string]any{"date": "2026-12-11", "description": "Despesa exemplo", "amountBRL": 50}
)

func TestWriteGuardSellsOncePerCode(t *testing.T) {
	f := guardFixture(t)
	url := "/api/trades/" + holding(t, f).ID + "/sell"
	first := f.do(t, "POST", url, sale, writeHeaders(codeA, "1"))
	again := f.do(t, "POST", url, sale, writeHeaders(codeA, "1"))
	retry := f.do(t, "POST", url, sale, writeHeaders(strings.ToUpper(codeA), "2"))
	for _, rec := range []*httptest.ResponseRecorder{first, again, retry} {
		if rec.Code != 200 || rec.Body.String() != first.Body.String() || rec.Header().Get("Content-Type") != "application/json" {
			t.Fatalf("resposta = %d %s", rec.Code, rec.Body)
		}
	}
	if left, sold := quantities(t, f); left != 9 || sold != 1 {
		t.Fatalf("um código: sobra %d, vendidas %d", left, sold)
	}
	f.do(t, "POST", url, sale, writeHeaders(codeB, "1"))
	f.do(t, "POST", url, sale, map[string]string{"X-Admin-Token": "admin"})
	if left, sold := quantities(t, f); left != 7 || sold != 3 {
		t.Fatalf("outro código e sem código gravam: sobra %d, vendidas %d", left, sold)
	}
}

func TestWriteGuardRepeatHidesFalseRefusal(t *testing.T) {
	f := guardFixture(t)
	url := "/api/trades/" + holding(t, f).ID
	for range 2 {
		if rec := f.do(t, "DELETE", url, nil, writeHeaders(codeA, "1")); rec.Code != 200 {
			t.Fatalf("apagar = %d %s", rec.Code, rec.Body)
		}
	}
}

func TestWriteGuardRefusalAndOtherContent(t *testing.T) {
	f := guardFixture(t)
	bad := map[string]any{"description": ""}
	for range 2 {
		if rec := f.do(t, "POST", "/api/expenses", bad, writeHeaders(codeA, "1")); rec.Code != 400 {
			t.Fatalf("recusa = %d %s", rec.Code, rec.Body)
		}
	}
	if rec := f.do(t, "POST", "/api/expenses", expense, writeHeaders(codeA, "2")); rec.Code != 409 || messageOf(rec) != writeReused {
		t.Fatalf("outro conteúdo = %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, "POST", "/api/expenses", expense, writeHeaders("abc", "1")); rec.Code != 400 || messageOf(rec) != writeBadCode {
		t.Fatalf("código torto = %d %s", rec.Code, rec.Body)
	}
	if n := expenseCount(t, f); n != 0 {
		t.Fatalf("despesas = %d", n)
	}
}

// guarded põe o guarda na frente de uma rota de mentira.
func guarded(s *Server, route http.HandlerFunc) func(code, attempt string, body io.Reader) *httptest.ResponseRecorder {
	h := s.guardWrites(route)
	return func(code, attempt string, body io.Reader) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/expenses", body)
		for k, v := range writeHeaders(code, attempt) {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
}

func guardServer(t *testing.T) *Server {
	t.Helper()
	return &Server{adminToken: "admin", WritesPath: filepath.Join(t.TempDir(), "writes.json")}
}

func TestWriteGuardRetryAfterRefusalRunsAgain(t *testing.T) {
	s, runs := guardServer(t), 0
	send := guarded(s, func(w http.ResponseWriter, _ *http.Request) {
		if runs++; runs == 1 {
			http.Error(w, "sem estoque", http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	for _, c := range []struct {
		attempt string
		status  int
		runs    int
	}{{"1", 409, 1}, {"1", 409, 1}, {"2", 204, 2}, {"1", 204, 2}, {"3", 204, 2}} {
		if rec := send(codeA, c.attempt, nil); rec.Code != c.status || runs != c.runs {
			t.Fatalf("tentativa %s = %d, gravações %d", c.attempt, rec.Code, runs)
		}
	}
}

func TestWriteGuardServerErrorIsNeverRepeated(t *testing.T) {
	s, runs := guardServer(t), 0
	route := func(w http.ResponseWriter, _ *http.Request) {
		runs++
		http.Error(w, "falhou no meio", http.StatusInternalServerError)
	}
	send := guarded(s, route)
	if rec := send(codeA, "1", nil); rec.Code != 500 {
		t.Fatalf("primeira = %d", rec.Code)
	}
	if rec := send(codeA, "1", nil); rec.Code != 500 {
		t.Fatalf("reenvio = %d", rec.Code)
	}
	if rec := send(codeA, "2", nil); messageOf(rec) != writeUnknown {
		t.Fatalf("nova tentativa = %d %s", rec.Code, rec.Body)
	}
	send = guarded(&Server{adminToken: "admin", WritesPath: s.WritesPath}, route)
	for _, attempt := range []string{"1", "2"} {
		if rec := send(codeA, attempt, nil); messageOf(rec) != writeUnknown {
			t.Fatalf("depois de reiniciar = %d %s", rec.Code, rec.Body)
		}
	}
	if runs != 1 {
		t.Fatalf("gravações = %d", runs)
	}
}

func TestWriteGuardPanicCountsAsUnknown(t *testing.T) {
	s := guardServer(t)
	send := guarded(s, func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) })
	func() {
		defer func() { _ = recover() }()
		send(codeA, "1", nil)
	}()
	if rec := send(codeA, "2", nil); messageOf(rec) != writeUnknown {
		t.Fatalf("resposta = %d %s", rec.Code, rec.Body)
	}
}

func TestWriteGuardAfterRestart(t *testing.T) {
	f := guardFixture(t)
	url := "/api/trades/" + holding(t, f).ID + "/sell"
	f.do(t, "POST", url, sale, writeHeaders(codeA, "1"))
	f.do(t, "POST", "/api/expenses", map[string]any{}, writeHeaders(codeB, "1"))
	saved, err := os.ReadFile(f.s.WritesPath)
	if err != nil {
		t.Fatal(err)
	}
	var rows []map[string]any
	if err := json.Unmarshal(saved, &rows); err != nil || len(rows) != 2 {
		t.Fatalf("arquivo = %s (%v)", saved, err)
	}
	for _, row := range rows {
		if len(row) != 5 || row["code"] == nil || row["attempt"] == nil || row["hash"] == nil || row["state"] == nil || row["at"] == nil {
			t.Fatalf("linha com campo a mais ou a menos: %v", row)
		}
	}
	if info, _ := os.Stat(f.s.WritesPath); info.Mode().Perm() != 0o600 {
		t.Fatalf("permissão = %v", info.Mode())
	}

	f = restart(f)
	for _, attempt := range []string{"1", "2"} {
		if rec := f.do(t, "POST", url, sale, writeHeaders(codeA, attempt)); rec.Code != 409 || messageOf(rec) != writeEntered {
			t.Fatalf("entrou = %d %s", rec.Code, rec.Body)
		}
	}
	if rec := f.do(t, "POST", "/api/expenses", map[string]any{}, writeHeaders(codeB, "1")); rec.Code != 409 || messageOf(rec) != writeRefused {
		t.Fatalf("recusada = %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, "POST", "/api/expenses", map[string]any{}, writeHeaders(codeB, "2")); rec.Code != 400 {
		t.Fatalf("recusada, nova tentativa = %d %s", rec.Code, rec.Body)
	}
	if left, sold := quantities(t, f); left != 9 || sold != 1 {
		t.Fatalf("sobra %d, vendidas %d", left, sold)
	}
}

func TestWriteGuardDamagedFileDoesNotStopServer(t *testing.T) {
	f := guardFixture(t)
	if err := os.WriteFile(f.s.WritesPath, []byte(`[{"code":`), 0o600); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if rec := f.do(t, "POST", "/api/expenses", expense, writeHeaders(codeA, "1")); rec.Code != 200 {
			t.Fatalf("despesa = %d %s", rec.Code, rec.Body)
		}
	}
	if n := expenseCount(t, f); n != 1 {
		t.Fatalf("despesas = %d", n)
	}
	if aside, _ := filepath.Glob(f.s.WritesPath + ".estragado-*"); len(aside) != 1 {
		t.Fatalf("separados = %v", aside)
	}
}

func TestWriteGuardFileThatCannotBeWritten(t *testing.T) {
	f := guardFixture(t)
	blocked := filepath.Join(t.TempDir(), "arquivo")
	if err := os.WriteFile(blocked, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	f.s.WritesPath = filepath.Join(blocked, "writes.json")
	for range 2 {
		if rec := f.do(t, "POST", "/api/expenses", expense, writeHeaders(codeA, "1")); rec.Code != 503 || messageOf(rec) != writeNotNoted {
			t.Fatalf("despesa com código = %d %s", rec.Code, rec.Body)
		}
	}
	if n := expenseCount(t, f); n != 0 {
		t.Fatalf("despesas = %d", n)
	}
	if rec := f.do(t, "POST", "/api/orders", validOrderBody(1, 25000), storefrontHeaders()); rec.Code != 200 {
		t.Fatalf("pedido do site = %d %s", rec.Code, rec.Body)
	}
}

func TestWriteGuardFailureAfterWritingStaysSuccess(t *testing.T) {
	s, runs := guardServer(t), 0
	send := guarded(s, func(w http.ResponseWriter, _ *http.Request) {
		runs++
		dir := filepath.Dir(s.WritesPath)
		if err := errors.Join(os.RemoveAll(dir), os.WriteFile(dir, nil, 0o600)); err != nil {
			t.Error(err)
		}
		_, _ = w.Write([]byte("gravado"))
	})
	for range 2 {
		if rec := send(codeA, "1", nil); rec.Code != 200 || rec.Body.String() != "gravado" {
			t.Fatalf("resposta = %d %s", rec.Code, rec.Body)
		}
	}
	if runs != 1 {
		t.Fatalf("gravações = %d", runs)
	}
}

// As rotas que passam livres pelo portão conferem a senha por dentro: o guarda confere
// antes, senão uma resposta guardada sairia para quem não tem senha.
func TestWriteGuardIgnoresCodeWithoutPassword(t *testing.T) {
	f := guardFixture(t)
	made := f.do(t, "POST", "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	var order struct{ ID string }
	if err := json.Unmarshal(made.Body.Bytes(), &order); err != nil {
		t.Fatal(err)
	}
	url, note := "/api/orders/"+order.ID, map[string]any{"notes": "nota"}
	if rec := f.do(t, "PATCH", url, note, writeHeaders(codeA, "1")); rec.Code != 200 {
		t.Fatalf("com senha = %d %s", rec.Code, rec.Body)
	}
	before, _ := os.ReadFile(f.s.WritesPath)
	for _, password := range []string{"", "errada"} {
		for _, c := range []struct{ method, path string }{{"PATCH", url}, {"PUT", "/api/promos/EXEMPLO"}, {"POST", "/api/postsale/liga-orders"}, {"POST", "/api/expenses"}} {
			for _, code := range []string{codeA, codeB} {
				h := writeHeaders(code, "1")
				h["X-Admin-Token"] = password
				rec := f.do(t, c.method, c.path, note, h)
				if rec.Code < 400 || strings.Contains(rec.Body.String(), "nota") || strings.Contains(rec.Body.String(), "gravação") {
					t.Fatalf("%s sem senha = %d %s", c.path, rec.Code, rec.Body)
				}
			}
		}
	}
	if after, _ := os.ReadFile(f.s.WritesPath); !bytes.Equal(before, after) {
		t.Fatalf("guardou sem senha: %s", after)
	}

	h := storefrontHeaders()
	h[writeCodeHeader] = codeB
	for range 2 {
		f.do(t, "POST", "/api/orders", validOrderBody(1, 25000), h)
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 3 {
		t.Fatalf("pedido do site seguiu o código: %d pedidos", len(all))
	}
}

func TestWriteGuardWaitsAndDoesNotBlockOthers(t *testing.T) {
	s := guardServer(t)
	var mu sync.Mutex
	runs := 0
	hold, started := make(chan struct{}), make(chan struct{})
	send := guarded(s, func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		runs++
		mu.Unlock()
		if r.Header.Get(writeCodeHeader) == codeA {
			close(started)
			<-hold
		}
		_, _ = w.Write([]byte("gravado"))
	})
	out := make(chan string, 4)
	for range 4 {
		go func() { out <- send(codeA, "1", nil).Body.String() }()
	}
	<-started
	if rec := send(codeB, "1", nil); rec.Body.String() != "gravado" {
		t.Fatalf("outra gravação ficou presa: %d %s", rec.Code, rec.Body)
	}
	close(hold)
	for range 4 {
		if got := <-out; got != "gravado" {
			t.Fatalf("resposta = %s", got)
		}
	}
	if runs != 2 {
		t.Fatalf("gravações = %d", runs)
	}
}

func TestWriteGuardOutlivesBrowserWithinLimit(t *testing.T) {
	s := guardServer(t)
	s.writes.timeout = 50 * time.Millisecond
	gone, leave := context.WithCancel(context.Background())
	var during, end error
	h := s.guardWrites(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leave()
		during = r.Context().Err()
		<-r.Context().Done()
		end = r.Context().Err()
		_, _ = w.Write([]byte("gravado"))
	}))
	req := httptest.NewRequestWithContext(gone, "POST", "/api/expenses", nil)
	for k, v := range writeHeaders(codeA, "1") {
		req.Header.Set(k, v)
	}
	h.ServeHTTP(httptest.NewRecorder(), req)
	if during != nil || !errors.Is(end, context.DeadlineExceeded) {
		t.Fatalf("durante = %v, fim = %v", during, end)
	}
}

func TestWriteGuardCutBodyDoesNotCount(t *testing.T) {
	s, got := guardServer(t), ""
	send := guarded(s, func(_ http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		got += string(body) + ";"
	})
	cut := io.MultiReader(strings.NewReader("met"), iotest.ErrReader(io.ErrUnexpectedEOF))
	if rec := send(codeA, "1", cut); rec.Code != 400 || messageOf(rec) != writeCutBody {
		t.Fatalf("cortado = %d %s", rec.Code, rec.Body)
	}
	if rec := send(codeA, "1", strings.NewReader("metade")); rec.Code != 200 || got != "metade;" {
		t.Fatalf("inteiro = %d, recebido %q", rec.Code, got)
	}
	if rec := send(codeB, "1", bytes.NewReader(make([]byte, writeBodyMax+1))); rec.Code != 413 || messageOf(rec) != writeBigBody {
		t.Fatalf("grande = %d %s", rec.Code, rec.Body)
	}
	if rec := send(codeB, "1", bytes.NewReader(make([]byte, writeBodyMax))); rec.Code != 200 || len(got) != len("metade;")+writeBodyMax+1 {
		t.Fatalf("no limite = %d, %d bytes", rec.Code, len(got))
	}
}

func photoForm(t *testing.T, sizes ...int) (string, []byte) {
	t.Helper()
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	for _, size := range sizes {
		part, _ := form.CreateFormFile("photo", "foto.jpg")
		body := make([]byte, size)
		copy(body, "\xff\xd8\xff\xe0")
		_, _ = part.Write(body)
	}
	_ = form.Close()
	return form.FormDataContentType(), buf.Bytes()
}

func TestWriteGuardPhotoOnceAndWithLimit(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	f := guardFixture(t)
	f.s.PhotoDir = t.TempDir()
	item := holding(t, f)
	send := func(code string, size int) *httptest.ResponseRecorder {
		kind, body := photoForm(t, size)
		req := httptest.NewRequest("POST", "/api/trades/"+item.ID+"/photo", bytes.NewReader(body))
		for k, v := range writeHeaders(code, "1") {
			req.Header.Set(k, v)
		}
		req.Header.Set("Content-Type", kind)
		rec := httptest.NewRecorder()
		f.s.Handler().ServeHTTP(rec, req)
		return rec
	}
	kind, body := photoForm(t, writeBodyMax)
	for range 2 {
		req := httptest.NewRequest("POST", "/api/trades/"+item.ID+"/photo", bytes.NewReader(body))
		for k, v := range writeHeaders(codeA, "1") {
			req.Header.Set(k, v)
		}
		req.Header.Set("Content-Type", kind)
		rec := httptest.NewRecorder()
		f.s.Handler().ServeHTTP(rec, req)
		var got trades.Trade
		if _ = json.Unmarshal(rec.Body.Bytes(), &got); rec.Code != 200 || len(got.Photos) != 1 {
			t.Fatalf("foto = %d %s", rec.Code, rec.Body)
		}
	}
	if files, _ := os.ReadDir(f.s.PhotoDir); len(files) != 1 {
		t.Fatalf("arquivos = %d", len(files))
	}
	if rec := send(codeB, maxPhotoBytes+1); rec.Code != 413 {
		t.Fatalf("foto grande = %d %s", rec.Code, rec.Body)
	}
	if left, _ := filepath.Glob(filepath.Join(os.TempDir(), "envio-*")); len(left) != 0 {
		t.Fatalf("temporários esquecidos: %v", left)
	}
}

// Acima de 32 MB no mesmo envio, o Go passa as fotos para arquivos temporários.
func TestWriteGuardLeavesNoTemporaryFile(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	f := guardFixture(t)
	f.s.PhotoDir = t.TempDir()
	item := holding(t, f)
	panics, waiting := false, 0
	server := httptest.NewServer(f.s.guardWrites(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.SetPathValue("id", item.ID)
		f.s.handleTradePhotoUpload(w, r)
		left, _ := filepath.Glob(filepath.Join(os.TempDir(), "multipart-*"))
		waiting = len(left)
		if panics {
			panic(http.ErrAbortHandler)
		}
	})))
	defer server.Close()
	for _, tc := range []struct {
		name, code string
		last       int
		panics     bool
		status     int
	}{
		{"guardadas", codeA, maxPhotoBytes, false, 200},
		{"uma grande demais", codeB, maxPhotoBytes + 1, false, 413},
		{"falha no meio", strings.Replace(codeA, "3f0c", "4f0c", 1), maxPhotoBytes, true, 0},
	} {
		panics, waiting = tc.panics, 0
		kind, body := photoForm(t, maxPhotoBytes, maxPhotoBytes, maxPhotoBytes, tc.last)
		req, _ := http.NewRequest("POST", server.URL+"/api/trades/"+item.ID+"/photo", bytes.NewReader(body))
		for k, v := range writeHeaders(tc.code, "1") {
			req.Header.Set(k, v)
		}
		req.Header.Set("Content-Type", kind)
		status := 0
		if res, err := http.DefaultClient.Do(req); err == nil {
			status = res.StatusCode
			res.Body.Close()
		}
		if status != tc.status {
			t.Fatalf("%s: resposta %d", tc.name, status)
		}
		if waiting == 0 {
			t.Fatalf("%s: o envio não passou por arquivo temporário", tc.name)
		}
		if left, _ := os.ReadDir(os.TempDir()); len(left) != 0 {
			t.Fatalf("%s: sobrou %v", tc.name, left)
		}
	}
}

func TestWriteGuardBigReplyAndExpiry(t *testing.T) {
	s, runs := guardServer(t), 0
	now := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	s.writes.now = func() time.Time { return now }
	s.writes.max = 2
	size := writeReplyMax + 1
	send := guarded(s, func(w http.ResponseWriter, _ *http.Request) {
		runs++
		_, _ = w.Write(make([]byte, size))
	})
	if rec := send(codeA, "1", nil); rec.Code != 200 || rec.Body.Len() != size {
		t.Fatalf("grande = %d, %d bytes", rec.Code, rec.Body.Len())
	}
	if rec := send(codeA, "1", nil); messageOf(rec) != writeEntered {
		t.Fatalf("repetição da grande = %d", rec.Code)
	}
	size = 2
	now = now.Add(time.Minute)
	send(codeB, "1", nil)
	now = now.Add(writeReplyKeep)
	codeC := strings.Replace(codeA, "3f0c", "4f0c", 1)
	send(codeC, "1", nil)
	if rec := send(codeB, "1", nil); messageOf(rec) != writeEntered {
		t.Fatalf("resposta velha devia ter saído da memória: %d %s", rec.Code, rec.Body)
	}
	if len(s.writes.entries) != 2 || s.writes.entries[codeA] != nil || runs != 3 {
		t.Fatalf("limite: %d códigos, gravações %d", len(s.writes.entries), runs)
	}
	now = now.Add(writeKeep)
	send(codeA, "1", nil)
	if len(s.writes.entries) != 1 {
		t.Fatalf("vencidos: %d códigos", len(s.writes.entries))
	}
}

func TestWriteGuardLeavesOutWhatIsNotItsJob(t *testing.T) {
	for path, want := range map[string]bool{
		"/api/arena/credit": false, "/api/export/image": false, "/api/refresh": false, "/api/tracking/capture": false,
		"/api/promos/check": false, "/api/shipping/quote": false, "/api/admin/reload": false, "/pagina": false,
		"/api/promos/CHECK10": true, "/api/trades/listings": true, "/api/orders/1": true, "/api/conversations/1/reply": true,
	} {
		if got := guardedWrite(httptest.NewRequest("POST", path, nil)); got != want {
			t.Errorf("%s = %v", path, got)
		}
	}
	if guardedWrite(httptest.NewRequest("GET", "/api/trades", nil)) {
		t.Error("leitura não passa pelo guarda")
	}
}
