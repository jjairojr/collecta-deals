package postsale

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// Servidor falso da IA para os testes do D-COB 3. Roda só em 127.0.0.1
// (httptest), com chave inventada, sem ler variável de ambiente nem arquivo de
// perfil (WithoutEnvironmentDefaults), sem repetir pedido (WithMaxRetries(0)).
// Um transporte recusa qualquer endereço que não seja o do servidor falso, então
// nada sai do Mac.

type dcobFakeClaude struct {
	mu       sync.Mutex
	srv      *httptest.Server
	replies  []map[string]any
	requests []map[string]any
	status   int
}

type dcobLoopbackOnly struct{ host string }

func (l dcobLoopbackOnly) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Host != l.host {
		return nil, errors.New("teste: endereço fora do servidor falso: " + r.URL.Host)
	}
	return http.DefaultTransport.RoundTrip(r)
}

func newDCOBFakeClaude(t *testing.T, replies ...map[string]any) (*dcobFakeClaude, *Claude) {
	t.Helper()
	f := &dcobFakeClaude{replies: replies}
	f.srv = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.srv.Close)
	c := NewClaude("chave-inventada-dcob", "")
	c.client = anthropic.NewClient(
		option.WithoutEnvironmentDefaults(),
		option.WithAPIKey("chave-inventada-dcob"),
		option.WithBaseURL(f.srv.URL),
		option.WithHTTPClient(&http.Client{Transport: dcobLoopbackOnly{host: f.srv.Listener.Addr().String()}}),
		option.WithMaxRetries(0),
	)
	return f, c
}

func (f *dcobFakeClaude) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	var req map[string]any
	_ = json.Unmarshal(body, &req)
	f.mu.Lock()
	f.requests = append(f.requests, req)
	status := f.status
	var reply map[string]any
	if len(f.replies) > 0 {
		reply = f.replies[0]
		if len(f.replies) > 1 {
			f.replies = f.replies[1:]
		}
	}
	f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if status != 0 {
		w.WriteHeader(status)
		fmt.Fprint(w, `{"type":"error","error":{"type":"api_error","message":"falha inventada"}}`)
		return
	}
	_ = json.NewEncoder(w).Encode(reply)
}

func (f *dcobFakeClaude) calls() []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]any(nil), f.requests...)
}

func dcobMessage(stop string, content ...map[string]any) map[string]any {
	return map[string]any{
		"id":            "msg_dcob",
		"type":          "message",
		"role":          "assistant",
		"model":         DefaultModel,
		"content":       content,
		"stop_reason":   stop,
		"stop_sequence": nil,
		"usage":         map[string]any{"input_tokens": 1, "output_tokens": 1},
	}
}

func dcobText(s string) map[string]any { return map[string]any{"type": "text", "text": s} }

func dcobToolUse(id, name string, input any) map[string]any {
	return map[string]any{"type": "tool_use", "id": id, "name": name, "input": input}
}

// dig desce por chaves e índices num JSON decodificado; nil se o caminho não existe.
func dcobDig(v any, path ...any) any {
	for _, p := range path {
		switch k := p.(type) {
		case string:
			m, ok := v.(map[string]any)
			if !ok {
				return nil
			}
			v = m[k]
		case int:
			a, ok := v.([]any)
			if !ok {
				return nil
			}
			if k < 0 {
				k += len(a)
			}
			if k < 0 || k >= len(a) {
				return nil
			}
			v = a[k]
		}
	}
	return v
}
