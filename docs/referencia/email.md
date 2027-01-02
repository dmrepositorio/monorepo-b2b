# E-mail do B2B

O B2B manda e-mail para:
- o código de verificação e a redefinição de senha do cliente PJ;
- o **convite do vendedor** e o "esqueci a senha" do vendedor, cada um com um link de uso único;
- os avisos de cadastro e o teste do painel.

Sem servidor de e-mail, nenhum desses e-mails sai. O convite do vendedor, por exemplo, responde com o erro "Não foi possível enviar o e-mail".

## Servidor: o docker-mailserver da própria máquina

Na instalação da DM Tecnologia (`aponta.cloud`), o B2B envia pelo **docker-mailserver** que já roda na mesma VPS. Não é preciso nenhum serviço pago.

| Item | Valor |
|---|---|
| Contêiner | `mailserver` (imagem `ghcr.io/docker-mailserver/docker-mailserver`) |
| Configuração | `/home/hermes/apps/mail-relay/` (`compose.yaml`, `mailserver.env`) |
| Host | `mail.aponta.cloud` |
| Porta | `465` (TLS implícito). A 587 com STARTTLS também funciona; a 25 não aceita login. |
| Conta de envio | `b2b@aponta.cloud` |
| Remetente | `b2b@aponta.cloud`, com o nome da empresa (ex.: "Social Distribuidora") |

**Como o B2B chega ao servidor:** a API se conecta a `mail.aponta.cloud:465` pelo IP público da própria VPS (72.60.51.181). Não precisa ligar redes do Docker. Testado de dentro do contêiner `b2b-local-api-1` em 16/12/2026: TLS válido, resposta `220 mail.aponta.cloud ESMTP`.

**Entrega (DNS do `aponta.cloud`):**
- SPF: `v=spf1 mx ~all`, e o MX é `mail.aponta.cloud`;
- DKIM: seletor `mail` (`mail._domainkey.aponta.cloud`), assinado pelo rspamd do mailserver;
- DMARC: `p=quarantine`.

O remetente precisa ser do domínio `aponta.cloud`. Com outro domínio, o SPF e o DKIM não batem e o e-mail cai no spam ou é recusado.

## Configurar

1. **Criar a conta de envio** (uma vez só). No terminal da VPS:
   ```bash
   docker exec -it mailserver setup email add b2b@aponta.cloud
   ```
   O comando pede a senha no terminal. A senha não vai para o git, nem para o chat, nem para scripts.
2. **Informar o servidor ao B2B.** No painel, em **Configurações → E-mail**, preencha o servidor principal:
   - Host: `mail.aponta.cloud`
   - Porta: `465`
   - Usuário: `b2b@aponta.cloud`
   - Senha: a do passo 1
   - E-mail do remetente: `b2b@aponta.cloud`
   - Nome do remetente: o nome da empresa

   O que se grava no painel vale na hora, sem reiniciar a API. Sem host no painel, a API usa as variáveis `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` e `MAIL_FROM_NAME` do `.env`, que fica fora do git. Não misture painel e `.env`: com host no painel, o `.env` inteiro é ignorado.
3. **Testar.** Na mesma tela, use **Enviar teste** para um e-mail seu. Depois convide um vendedor em **Vendedores → Convidar**.

O servidor de reserva (SendPulse) é opcional. Quando está configurado, o B2B tenta por ele se o principal falhar.

## Link do convite

O link do e-mail aponta para a loja: `https://<loja>/entrar/acesso?token=...`.
- A API tira o endereço de `LOJA_PUBLIC_URL`.
- Sem essa variável, usa `API_PUBLIC_URL` sem o `api-` e sem o `/api`: `https://api-b2b.aponta.cloud/api` vira `https://b2b.aponta.cloud`.
- Só é preciso definir `LOJA_PUBLIC_URL` quando a loja não segue esse padrão.

## Manutenção

- **Certificado TLS:** o Caddy renova o certificado de `mail.aponta.cloud`, mas a cópia para o mailserver ainda é manual. Veja `/home/hermes/apps/mail-relay/RENOVACAO_CERT_PENDENTE.md`. O certificado atual vence em **18/01/2027**. Se vencer, o envio falha com erro de certificado.
- **Logs de envio:**
  - do lado do servidor: `docker logs mailserver` ou `/home/hermes/apps/mail-relay/docker-data/dms/mail-logs/`;
  - do lado do B2B: os logs da API mostram só um hash do destinatário, nunca o e-mail.
- **Trocar a senha da conta:** `docker exec -it mailserver setup email update b2b@aponta.cloud`, e depois atualize a senha no painel.
