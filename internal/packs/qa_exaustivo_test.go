package packs

import (
	"fmt"
	"testing"
)

// QA: todos os estoques pequenos, até 3 reservas de 1 item, o balcão vende algo, e o pedido novo leva o
// máximo que o site oferece. Todos pagam em todas as ordens. O novo tem de sair pago, e só pode
// perder para ele quem comprou booster: o que o balcão vendeu, ou a caixa que ia abrir, era dele.
type qaEst struct{ q [3]int } // 0 booster, 1 caixa, 2 case

func (e *qaEst) baixa(n, k int, u [2]int) bool {
	if e.q[k] >= n {
		e.q[k] -= n
		return true
	}
	if k == 2 {
		return false
	}
	ab := (n - e.q[k] + u[k] - 1) / u[k]
	if e.q[k+1] < ab {
		return false
	}
	e.q[k+1] -= ab
	e.q[k] += ab*u[k] - n
	return true
}

type qaPed struct{ k, n int }

func qaShelf(q [3]int, u [2]int, niveis int) Shelf {
	s := Shelf{families: map[string][]Link{}, listed: map[string]int{}, held: map[string]int{}, inside: map[string]bool{"0": true, "1": true}}
	var fam []Link
	if niveis == 3 {
		fam = []Link{{ChildSKU: "0", ParentSKU: "1", Units: u[0]}, {ChildSKU: "1", ParentSKU: "2", Units: u[1]}}
	} else {
		fam = []Link{{ChildSKU: "1", ParentSKU: "2", Units: u[1]}}
	}
	for i := 0; i < 3; i++ {
		k := fmt.Sprint(i)
		s.families[k] = fam
		s.listed[k], s.held[k] = q[i], q[i]
	}
	return s
}

func TestQAExaustivo(t *testing.T) {
	perms := map[int][][]int{1: {{0}}, 2: {{0, 1}, {1, 0}}, 3: {{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}}, 4: nil}
	var gera func(p []int, r []int)
	gera = func(p, r []int) {
		if len(r) == 0 {
			perms[4] = append(perms[4], append([]int(nil), p...))
			return
		}
		for i := range r {
			gera(append(append([]int(nil), p...), r[i]), append(append([]int(nil), r[:i]...), r[i+1:]...))
		}
	}
	gera(nil, []int{0, 1, 2, 3})
	for _, niveis := range []int{2, 3} {
		for _, u := range [][2]int{{2, 2}, {3, 2}, {2, 3}} {
			if niveis == 2 && u[0] == 3 {
				continue
			}
			casos, ruins, tira, injustos, mostra := 0, 0, 0, 0, 0
			maxP := 4
			if niveis == 2 {
				maxP = 0
			}
			for c := 0; c <= 3; c++ {
				for b := 0; b <= 3; b++ {
					for p := 0; p <= maxP; p++ {
						ini := [3]int{p, b, c}
						sh := qaShelf(ini, u, niveis)
						var ops []qaPed
						for k := 0; k < 3; k++ {
							if niveis == 2 && k == 0 {
								continue
							}
							for n := 1; n <= 9; n++ {
								ops = append(ops, qaPed{k, n})
							}
						}
						var rec func(res []qaPed, from int)
						test := func(res []qaPed) {
							rs := map[string]int{}
							for _, r := range res {
								rs[fmt.Sprint(r.k)] += r.n
							}
							for k := 0; k < 3; k++ {
								for v := 1; v <= ini[k]; v++ {
									dep := ini
									dep[k] -= v
									s2 := qaShelf(dep, u, niveis)
									for nk := 0; nk < 3; nk++ {
										if niveis == 2 && nk == 0 {
											continue
										}
										m := s2.Room(fmt.Sprint(nk), rs, 60)
										if m == 0 {
											continue
										}
										casos++
										todos := append(append([]qaPed(nil), res...), qaPed{nk, m})
										falhou, tirou := false, false
										for _, pm := range perms[len(todos)] {
											e, e0 := qaEst{dep}, qaEst{dep}
											for _, i := range pm {
												ok := e.baixa(todos[i].n, todos[i].k, u)
												if i == len(todos)-1 {
													falhou = falhou || !ok
												} else if e0.baixa(todos[i].n, todos[i].k, u) && !ok {
													tirou = true
													if todos[i].k > 0 {
														injustos++
													}
												}
											}
										}
										if tirou && !falhou {
											tira++
										}
										if falhou {
											ruins++
											if mostra < 4 && len(res) <= 2 {
												mostra++
												t.Logf("níveis %d, 1 caixa=%d boosters, 1 case=%d caixas | estoque %d cases %d caixas %d boosters | reservas %v | balcão vendeu %d de %d | site oferece %d de %d e alguém fica sem", niveis, u[0], u[1], c, b, p, res, v, k, m, nk)
											}
										}
									}
								}
							}
						}
						rec = func(res []qaPed, from int) {
							if len(res) > 0 {
								test(res)
							}
							if len(res) == 3 {
								return
							}
							for i := from; i < len(ops); i++ {
								rs := map[string]int{}
								for _, r := range res {
									rs[fmt.Sprint(r.k)] += r.n
								}
								if sh.Fits(fmt.Sprint(ops[i].k), rs, map[string]int{fmt.Sprint(ops[i].k): ops[i].n}) {
									rec(append(append([]qaPed(nil), res...), ops[i]), i)
								}
							}
						}
						rec(nil, 0)
					}
				}
			}
			t.Logf("RESUMO níveis %d u=%v: casos %d, novo fica sem %d, novo tira de quem reservou (só em outra ordem) %d", niveis, u, casos, ruins, tira)
			if casos == 0 || ruins > 0 || injustos > 0 {
				t.Errorf("níveis %d u=%v: em %d casos, o novo fica sem em %d e tira caixa ou case de outro em %d", niveis, u, casos, ruins, injustos)
			}
		}
	}
}
