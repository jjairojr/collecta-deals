package main

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"opdeals/internal/adtestq"
)

// Sem expansão nos públicos personalizados (28/11/2026): o remarketing
// f46ffbebe6ba7fd8 subiu com targeting_relaxation_types {"custom_audience":1},
// que o Meta liga por padrão quando o campo não vai, mesmo com
// advantage_audience 0. A proposta aprovada era só remarketing. Agora o conjunto
// vai com a expansão desligada e o executor confere no Meta antes e depois de
// ativar; se ela voltar ligada, ou se não der para confirmar, o teste não fica
// no ar.

const expansionReadTries = 3

// errExpansion marca a expansão que o Meta devolveu ligada ou sem confirmação.
var errExpansion = errors.New("o Meta não confirmou a expansão de público desligada")

// noExpansion é o opt-out documentado, dentro do targeting.
func noExpansion() map[string]int {
	return map[string]int{"custom_audience": 0, "lookalike": 0}
}

type expansionState struct {
	Relaxation map[string]int `json:"targeting_relaxation_types"`
	Automation struct {
		Advantage int `json:"advantage_audience"`
	} `json:"targeting_automation"`
	Optimization string           `json:"targeting_optimization"`
	Implicit     []map[string]any `json:"expanded_implicit_custom_audiences"`
}

// problems diz o que impede de afirmar que a expansão está desligada. Campo
// ausente conta como problema: sem valor, o padrão do Meta é ligado.
func (s expansionState) problems() []string {
	var out []string
	for _, key := range []string{"custom_audience", "lookalike"} {
		switch v, ok := s.Relaxation[key]; {
		case !ok:
			out = append(out, "targeting_relaxation_types."+key+" não veio")
		case v != 0:
			out = append(out, fmt.Sprintf("targeting_relaxation_types.%s = %d", key, v))
		}
	}
	if s.Automation.Advantage != 0 {
		out = append(out, "advantage_audience ligado")
	}
	if s.Optimization != "" && s.Optimization != "none" {
		out = append(out, "targeting_optimization = "+s.Optimization)
	}
	// A nossa leitura não devolve este campo hoje; se vier, conta.
	if n := len(s.Implicit); n > 0 {
		out = append(out, fmt.Sprintf("%d públicos implícitos acrescentados pelo Meta", n))
	}
	return out
}

// checkExpansion confere no Meta, só para público personalizado, que o conjunto
// está sem expansão. Uma leitura que falha é tentada de novo.
func (e *executor) checkExpansion(ctx context.Context, t adtestq.Test, adSetID string) error {
	if _, ok := customAudienceEnv[t.Audience]; !ok {
		return nil
	}
	var err error
	for try := 0; try < expansionReadTries; try++ {
		if try > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(e.startedWait * time.Duration(try)):
			}
		}
		var set struct {
			Targeting expansionState `json:"targeting"`
		}
		if err = e.g.get(ctx, adSetID, url.Values{"fields": {"targeting"}}, &set); err != nil {
			continue
		}
		if p := set.Targeting.problems(); len(p) > 0 {
			return fmt.Errorf("%w no conjunto %s (público %s): %s", errExpansion, adSetID, t.Audience, strings.Join(p, "; "))
		}
		return nil
	}
	return fmt.Errorf("não consegui conferir a expansão do conjunto %s: %w", adSetID, err)
}

// activate põe a campanha no ar só com a expansão conferida antes e depois: o
// começo do teste é uns minutos à frente, então a segunda conferência vem antes
// de qualquer gasto. Quem chama pausa a campanha quando volta erro.
func (e *executor) activate(ctx context.Context, t adtestq.Test, meta adtestq.Meta) error {
	if err := e.checkExpansion(ctx, t, meta.AdSetID); err != nil {
		return err
	}
	if err := e.setStatus(ctx, meta, "ACTIVE"); err != nil {
		return err
	}
	return e.checkExpansion(ctx, t, meta.AdSetID)
}
