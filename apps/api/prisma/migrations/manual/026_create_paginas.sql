-- Páginas institucionais editadas no painel (menu "Páginas") e servidas na
-- loja em /<slug>. Já nasce com a Política de Privacidade, que a Google Play
-- exige linkada na ficha do app.

CREATE TABLE IF NOT EXISTS paginas (
    id         BIGSERIAL    PRIMARY KEY,
    slug       VARCHAR(80)  NOT NULL UNIQUE,
    titulo     VARCHAR(160) NOT NULL,
    conteudo   TEXT         NOT NULL DEFAULT '',
    publicada  BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

INSERT INTO paginas (slug, titulo, conteudo) VALUES (
  'privacidade',
  'Política de Privacidade',
  $html$
<p>Esta política explica como a <strong>Social Distribuidora</strong> trata os dados pessoais de quem usa o app Social Distribuidora e a loja B2B (b2b.socialdistribuidora.com.br), conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018 — LGPD).</p>
<h2>Quais dados coletamos</h2>
<ul>
<li><strong>Cadastro da empresa:</strong> CNPJ, razão social, nome fantasia, inscrição estadual, endereço, e-mail e telefone.</li>
<li><strong>Conta de acesso:</strong> login, senha (guardada de forma criptografada) e permissões.</li>
<li><strong>Pedidos e financeiro:</strong> itens, valores, formas de pagamento, notas fiscais e títulos.</li>
<li><strong>Vendedores no app:</strong> localização (GPS) e foto da fachada no momento do check-in de visita, apenas quando o check-in é feito.</li>
<li><strong>Dados técnicos:</strong> registros de acesso e erros, para segurança e suporte.</li>
</ul>
<h2>Para que usamos</h2>
<ul>
<li>Permitir o acesso à loja e ao app e a realização de pedidos.</li>
<li>Calcular preços, frete e condições de pagamento da sua empresa.</li>
<li>Emitir notas fiscais e cumprir obrigações legais e fiscais.</li>
<li>Comprovar as visitas da equipe comercial.</li>
<li>Enviar comunicações sobre pedidos e, se você se inscrever, novidades.</li>
</ul>
<h2>Com quem compartilhamos</h2>
<p>Os dados ficam no nosso sistema de gestão (ERP) e em servidores contratados. São compartilhados apenas com transportadoras, instituições de pagamento e órgãos públicos quando necessário para entregar o pedido, receber o pagamento ou cumprir a lei. Não vendemos dados pessoais.</p>
<h2>Por quanto tempo guardamos</h2>
<p>Enquanto a conta estiver ativa. Documentos fiscais e financeiros são guardados pelo prazo exigido em lei, mesmo após a exclusão da conta.</p>
<h2>Seus direitos</h2>
<p>Você pode pedir acesso, correção ou exclusão dos seus dados, e revogar consentimentos. Para pedir a exclusão, use a página <a href="/excluir-dados">Exclusão de dados</a>.</p>
<h2>Contato</h2>
<p>Central de atendimento: 0800 595 010, de segunda a sexta das 8h às 18h e aos sábados das 8h às 12h.</p>
<p><em>Última atualização: novembro de 2026.</em></p>
$html$
) ON CONFLICT (slug) DO NOTHING;

-- Rollback:
-- DROP TABLE IF EXISTS paginas;
