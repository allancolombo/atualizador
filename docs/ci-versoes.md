# Consulta de versões pela CI

`GET /api/v1/ci/releases` lista as versões de pacote publicadas e diz se cada uma
já foi liberada aos clientes. É somente leitura e usa o mesmo token de API que
envia os pacotes (`Authorization: Bearer ci_...`).

| Parâmetro | Uso |
| --- | --- |
| `product` | Código do produto, por exemplo `servidor`. Sem ele, todos os produtos do token. |
| `version` | Versão exata, por exemplo `26.12.16`. |
| `limit` | Quantas versões devolver: de 1 a 500, padrão 100. |

```json
{
  "versions": [
    {
      "product": "servidor",
      "version": "26.12.16",
      "releasedToCustomers": true,
      "releasedAt": "2026-12-22T15:00:00Z",
      "channels": [
        { "channel": "production", "state": "released", "publishedAt": "2026-12-21T08:00:00Z", "releasedAt": "2026-12-22T15:00:00Z" },
        { "channel": "test", "state": "released", "publishedAt": "2026-12-20T10:00:00Z", "releasedAt": "2026-12-20T10:00:00Z" }
      ]
    }
  ]
}
```

- A ordem é da publicação mais recente para a mais antiga. As datas estão em UTC.
- `releasedToCustomers`: disponível agora para todos os clientes em `production`.
- `releasedAt`: quando foi liberada para todos em `production`, ou `null` se nunca
  foi. Se `releasedToCustomers` for `false` e houver data, a versão foi liberada e
  depois retirada.
- `channels`: um item por canal em que a versão foi publicada. Em `state`:
  - `released`: disponível para todos os terminais daquele canal;
  - `selected`: só para clientes escolhidos, o que inclui a versão em teste automático;
  - `blocked`: bloqueada, reprovada no teste ou excluída;
  - `inactive`: desativada no painel.
- Pacote enviado pela CI e ainda não publicado não aparece. Para saber de uma versão,
  consulte com `version`: lista vazia quer dizer que ela não foi publicada em canal algum.
- "Liberada" não quer dizer instalada: cada cliente atualiza no seu tempo.

Erros: `401 {"error":"invalid_api_token"}` com token ausente, inválido ou revogado,
e `403 {"error":"scope_denied"}` quando o token não alcança o `product` pedido.

## Alcance do token

A consulta respeita os produtos do token, mas mostra todos os canais. Assim, um token
que só envia em `test` sabe se a versão chegou a `production`. Não acrescente o canal
`production` ao token para isso: ele passaria a poder enviar pacotes de produção.

A resposta não traz clientes, quantidades, notas nem endereço do arquivo.
