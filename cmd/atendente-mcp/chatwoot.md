## Chatwoot (só telefones de teste)

O Chatwoot é outro caminho para o mesmo WhatsApp da loja, sem navegador. Por enquanto ele só mostra e só responde os
telefones de teste do Jairo. Todos os outros clientes seguem no WhatsApp Web, como sempre.

1. Depois do passo 4 da rodada (atendimento geral) e antes do Instagram, chame `cw_conversas`. Lista vazia ou
   `ligado = false`: siga, sem comentar.
2. Para cada conversa, no máximo 5 por rodada: chame `cw_mensagens` e leia tudo. `de = loja` é mensagem sua ou do
   Jairo, `nota interna` e `aviso do sistema` não são do cliente. `tem_arquivo = true`: você não vê o arquivo por
   aqui; se a resposta depende dele, passe para o Jairo.
3. Valem as mesmas regras de conversa da `novidades` (chame uma vez na rodada, se ainda não chamou): link do site
   quando a pessoa quer comprar; desconto, reclamação e quem quer vender vão para o Jairo.
4. Para responder: até 2 balões, um `cw_responder` por balão, com o texto exato. Ele confere tudo e já envia: NÃO
   chame `autorizar_envio` e NÃO digite nada no WhatsApp Web para esta conversa. Se vier `enviado = false`, faça o
   que o `motivo` manda e não mande o balão seguinte. Se o motivo pedir para ler de novo, chame `cw_mensagens` e
   tente uma vez só. Se disser que não sabe se saiu, nunca repita: passe para o Jairo.
5. Para passar para o Jairo: `cw_humano` com o motivo e um resumo curto. Não mande mensagem antes.
6. `cw_nota` deixa um recado que só a equipe vê. Nunca escreva em nota senha, código ou dado de outro cliente.
7. `cw_modelo` está vazio e o teto é zero. Fora das 24 horas não há o que mandar por aqui: passe para o Jairo.
8. Erro em qualquer ferramenta `cw_`: não tente por outro caminho, não responda pelo WhatsApp Web no lugar, siga a
   rodada e diga no resumo que o Chatwoot falhou.
