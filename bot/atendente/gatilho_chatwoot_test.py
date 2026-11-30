"""python3 -I bot/atendente/gatilho_chatwoot_test.py"""
import importlib.util
import os
import tempfile
import unittest

AQUI = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("gatilho", os.path.join(AQUI, "gatilho-chatwoot.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

OK = {"recebendo": True, "canal": "teste", "esperando": 1, "desde": "a"}


class Decidir(unittest.TestCase):
    def test_acorda(self):
        self.assertTrue(g.decidir(OK, {}, 10_000, 12)[0])
        self.assertTrue(g.decidir({**OK, "canal": "chatwoot"}, {}, 10_000, 8)[0])

    def test_nao_acorda(self):
        for nome, resposta, estado, hora in [
            ("canal web", {**OK, "canal": "web"}, {}, 12),
            ("canal nenhum", {**OK, "canal": "nenhum"}, {}, 12),
            ("sem canal", {"recebendo": True, "esperando": 1}, {}, 12),
            ("desligado", {**OK, "recebendo": False}, {}, 12),
            ("vazio", {}, {}, 12),
            ("nada", {**OK, "esperando": 0}, {}, 12),
            ("noite", OK, {}, 22),
            ("cedo", OK, {}, 7),
            ("há pouco", {**OK, "desde": "b"}, {"quando": 9_900, "desde": "a"}, 12),
            ("mesma espera", OK, {"quando": 9_500, "desde": "a"}, 12),
        ]:
            self.assertFalse(g.decidir(resposta, estado, 10_000, hora)[0], nome)

    def test_nova_ou_antiga_acorda(self):
        self.assertTrue(g.decidir({**OK, "desde": "b"}, {"quando": 9_500, "desde": "a"}, 10_000, 12)[0])
        self.assertTrue(g.decidir(OK, {"quando": 9_000, "desde": "a"}, 10_000, 12)[0])

    def test_desligado_nao_chama_ninguem(self):
        def nunca(*_):
            raise AssertionError("chamou a rede")
        g.perguntar = g.acordar = nunca
        with tempfile.NamedTemporaryFile("w", suffix=".env") as f:
            f.write("LIGADO=0\n")
            f.flush()
            g.main(["x", f.name])


if __name__ == "__main__":
    unittest.main()
