-- Estrutura do banco na migração 058, sem dados. Base do CI para bancos novos.
--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15
-- Dumped by pg_dump version 16.15

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: acesso_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.acesso_links (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    finalidade character varying(20) NOT NULL,
    token_hash character(64) NOT NULL,
    expira_em timestamp(0) without time zone NOT NULL,
    usado_em timestamp(0) without time zone,
    criado_por bigint,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: acesso_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.acesso_links_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: acesso_links_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.acesso_links_id_seq OWNED BY public.acesso_links.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    sid uuid,
    perfil character varying(20) NOT NULL,
    codvend integer,
    codparc integer,
    metodo character varying(10) NOT NULL,
    rota character varying(255) NOT NULL,
    status integer NOT NULL,
    nunota integer,
    ip character varying(64),
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: banners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.banners (
    id bigint NOT NULL,
    slot character varying(40) NOT NULL,
    object_key character varying(255) NOT NULL,
    mime character varying(60) NOT NULL,
    bytes integer NOT NULL,
    titulo character varying(120),
    link character varying(500),
    ordem smallint DEFAULT 0 NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    inicia_em timestamp(0) with time zone,
    termina_em timestamp(0) with time zone,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    object_key_celular character varying(255)
);


--
-- Name: banners_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.banners_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: banners_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.banners_id_seq OWNED BY public.banners.id;


--
-- Name: carteira_vendedores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.carteira_vendedores (
    codvend integer NOT NULL,
    todos_clientes boolean DEFAULT false NOT NULL,
    alterado_por bigint,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: checkin_foto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkin_foto (
    codchk integer NOT NULL,
    codparc integer NOT NULL,
    codvend integer NOT NULL,
    object_key character varying(255) NOT NULL,
    mime character varying(60) NOT NULL,
    bytes integer NOT NULL,
    sha256 character varying(64) NOT NULL,
    capturado_em timestamp(0) without time zone,
    recebido_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    atraso_segundos integer,
    camera_marca character varying(80),
    camera_modelo character varying(80),
    gps_latitude numeric(10,7),
    gps_longitude numeric(10,7),
    exif_latitude numeric(10,7),
    exif_longitude numeric(10,7),
    exif json,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: checkins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkins (
    codchk integer NOT NULL,
    codparc integer NOT NULL,
    nomeparc character varying(200),
    cliente_cnpj character varying(30),
    codvend integer NOT NULL,
    nomevend character varying(160),
    registrado_em timestamp(0) with time zone NOT NULL,
    latitude numeric(10,7) NOT NULL,
    longitude numeric(10,7) NOT NULL,
    latitude_cliente numeric(10,7),
    longitude_cliente numeric(10,7),
    distancia_metros integer,
    justificativa character varying(500),
    created_at timestamp(0) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: checkins_codchk_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.checkins_codchk_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: checkins_codchk_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.checkins_codchk_seq OWNED BY public.checkins.codchk;


--
-- Name: checkouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkouts (
    id bigint NOT NULL,
    codparc integer NOT NULL,
    nomeparc character varying(200),
    cliente_cnpj character varying(30),
    cliente_cidade character varying(160),
    codvend integer NOT NULL,
    nomevend character varying(160),
    registrado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    observacao character varying(1000) DEFAULT ''::character varying NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: checkouts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.checkouts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: checkouts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.checkouts_id_seq OWNED BY public.checkouts.id;


--
-- Name: customer_geo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_geo (
    codparc integer NOT NULL,
    latitude numeric(10,7),
    longitude numeric(10,7),
    origem character varying(20) NOT NULL,
    endereco character varying(255),
    erro character varying(255),
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: erp_estoque; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_estoque (
    codprod integer NOT NULL,
    codemp integer NOT NULL,
    codlocal integer NOT NULL,
    estoque numeric(18,4) DEFAULT 0 NOT NULL,
    reservado numeric(18,4) DEFAULT 0 NOT NULL,
    origem character varying(300) NOT NULL,
    sincronizado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: erp_fotos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_fotos (
    codprod integer NOT NULL,
    erp character varying(300) NOT NULL,
    bytes integer NOT NULL,
    alterado character varying(1000),
    mime character varying(40),
    object_key character varying(255),
    copiado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: erp_produtos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_produtos (
    codprod integer NOT NULL,
    origem character varying(300) NOT NULL,
    descrprod character varying(300),
    referencia character varying(100),
    refforn character varying(100),
    marca character varying(100),
    codvol character varying(10),
    agrupmin numeric(18,4),
    impoe_agrup boolean DEFAULT false NOT NULL,
    codgrupoprod integer,
    preco_base numeric(18,6),
    descr_norm character varying(300) DEFAULT ''::character varying NOT NULL,
    marca_norm character varying(100) DEFAULT ''::character varying NOT NULL,
    busca text DEFAULT ''::text NOT NULL,
    codigos text DEFAULT ''::text NOT NULL,
    alterado_erp character varying(19),
    atualizado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    sincronizado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    pesobruto numeric(14,4),
    pesoliq numeric(14,4),
    altura numeric(14,4),
    largura numeric(14,4),
    espessura numeric(14,4),
    medidas_lidas boolean DEFAULT false NOT NULL
);


--
-- Name: erp_vendedores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_vendedores (
    codvend integer NOT NULL,
    origem character varying(300) NOT NULL,
    nome character varying(120) NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    tipo smallint,
    email character varying(200),
    codemp integer,
    nome_empresa character varying(200),
    codparc integer,
    nome_parceiro character varying(200),
    codger integer,
    nome_gerente character varying(120),
    codcencus integer,
    nome_cencus character varying(200),
    codreg integer,
    nome_regiao character varying(200),
    codusu integer,
    nome_usuario character varying(120),
    email_usuario character varying(200),
    erro_leitura character varying(300),
    removido_no_erp boolean DEFAULT false NOT NULL,
    sincronizado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: exclusao_dados; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exclusao_dados (
    id bigint NOT NULL,
    cnpj character varying(14) NOT NULL,
    email character varying(180) NOT NULL,
    responsavel character varying(120) NOT NULL,
    concluido_em timestamp(0) without time zone,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: exclusao_dados_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exclusao_dados_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exclusao_dados_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exclusao_dados_id_seq OWNED BY public.exclusao_dados.id;


--
-- Name: frete_regras; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frete_regras (
    id bigint NOT NULL,
    codparctransp integer NOT NULL,
    descricao character varying(120),
    modalidade character varying(30),
    coduf integer,
    codcid integer,
    cep_ini character(8),
    cep_fim character(8),
    valor_min numeric(14,2) DEFAULT 0 NOT NULL,
    valor_max numeric(14,2),
    peso_min numeric(14,3) DEFAULT 0 NOT NULL,
    peso_max numeric(14,3),
    valor_fixo numeric(14,2) DEFAULT 0 NOT NULL,
    percentual numeric(7,4) DEFAULT 0 NOT NULL,
    valor_kg numeric(14,4) DEFAULT 0 NOT NULL,
    pedagio_100kg numeric(14,2) DEFAULT 0 NOT NULL,
    minimo numeric(14,2) DEFAULT 0 NOT NULL,
    gratis_acima numeric(14,2),
    prazo_dias integer,
    prioridade integer DEFAULT 0 NOT NULL,
    padrao boolean DEFAULT false NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    alterado_por bigint,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: frete_regras_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.frete_regras_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: frete_regras_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.frete_regras_id_seq OWNED BY public.frete_regras.id;


--
-- Name: mercadopago_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mercadopago_orders (
    nunota integer NOT NULL,
    codparc integer NOT NULL,
    metodo character varying(20) NOT NULL,
    codtipvenda integer NOT NULL,
    status character varying(30) DEFAULT 'aguardando_pagamento'::character varying NOT NULL,
    mp_payment_id_aprovado character varying(64),
    confirmado_erp_em timestamp(0) without time zone,
    ultimo_erro_erp character varying(500),
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: mercadopago_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mercadopago_payments (
    id bigint NOT NULL,
    nunota integer NOT NULL,
    codparc integer NOT NULL,
    user_id bigint NOT NULL,
    metodo character varying(20) NOT NULL,
    idempotency_key character varying(64) NOT NULL,
    mp_payment_id character varying(64),
    status character varying(40) DEFAULT 'creating'::character varying NOT NULL,
    status_detail character varying(100),
    valor numeric(14,2) NOT NULL,
    parcelas smallint DEFAULT 1 NOT NULL,
    payment_method_id character varying(50),
    issuer_id character varying(50),
    pix_qr_code text,
    pix_qr_code_base64 text,
    boleto_url character varying(1000),
    boleto_linha_digitavel character varying(120),
    expira_em timestamp(0) with time zone,
    aprovado_em timestamp(0) with time zone,
    ultimo_payload_seguro jsonb,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: mercadopago_payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.mercadopago_payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: mercadopago_payments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.mercadopago_payments_id_seq OWNED BY public.mercadopago_payments.id;


--
-- Name: mercadopago_test_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mercadopago_test_orders (
    nunota integer NOT NULL,
    codparc integer NOT NULL,
    codemp integer NOT NULL,
    codvend integer NOT NULL,
    valor numeric(14,2) NOT NULL,
    observacao text,
    itens jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: mercadopago_teste_nunota_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.mercadopago_teste_nunota_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: mercadopago_webhook_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mercadopago_webhook_events (
    id bigint NOT NULL,
    event_key character varying(160) NOT NULL,
    x_request_id character varying(120),
    mp_notification_id character varying(80),
    mp_payment_id character varying(64),
    action character varying(80),
    event_type character varying(40),
    status_consultado character varying(40),
    nunota integer,
    processado boolean DEFAULT false NOT NULL,
    resultado character varying(80),
    erro character varying(500),
    received_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    processed_at timestamp(0) without time zone
);


--
-- Name: mercadopago_webhook_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.mercadopago_webhook_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: mercadopago_webhook_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.mercadopago_webhook_events_id_seq OWNED BY public.mercadopago_webhook_events.id;


--
-- Name: meta_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meta_log (
    id bigint NOT NULL,
    codvend integer NOT NULL,
    mes character(7) NOT NULL,
    user_id bigint,
    usuario character varying(255) NOT NULL,
    antes numeric(15,2) NOT NULL,
    depois numeric(15,2) NOT NULL,
    criado_em timestamp(0) without time zone DEFAULT now() NOT NULL
);


--
-- Name: meta_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.meta_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: meta_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.meta_log_id_seq OWNED BY public.meta_log.id;


--
-- Name: migrations_manuais; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.migrations_manuais (
    nome character varying(255) NOT NULL,
    aplicada_em timestamp(0) without time zone DEFAULT now() NOT NULL
);


--
-- Name: newsletter; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.newsletter (
    id bigint NOT NULL,
    nome character varying(120),
    email character varying(180) NOT NULL,
    origem character varying(40) DEFAULT 'home'::character varying NOT NULL,
    descadastrado_em timestamp(0) without time zone,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: newsletter_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.newsletter_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: newsletter_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.newsletter_id_seq OWNED BY public.newsletter.id;


--
-- Name: orcamentos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orcamentos (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    codvend integer NOT NULL,
    vendedor_nome character varying(160),
    vendedor_email character varying(180),
    codemp integer NOT NULL,
    codparc integer NOT NULL,
    cliente_razao_social character varying(200),
    cliente_nome character varying(200),
    cliente_cnpj character varying(30),
    cliente_ie character varying(40),
    cliente_email character varying(180),
    cliente_perfil character varying(120),
    cliente_endereco character varying(350),
    codtipvenda integer,
    prazo_venda character varying(160),
    codcontato_entrega integer,
    cidade_entrega character varying(160),
    codparctransp integer,
    transportadora character varying(160),
    tipo_frete character varying(80),
    observacao text,
    total_itens integer DEFAULT 0 NOT NULL,
    total_pecas numeric(14,4) DEFAULT 0 NOT NULL,
    valor_produtos numeric(14,2) DEFAULT 0 NOT NULL,
    valor_desconto numeric(14,2) DEFAULT 0 NOT NULL,
    valor_com_desconto numeric(14,2) DEFAULT 0 NOT NULL,
    valor_frete numeric(14,2) DEFAULT 0 NOT NULL,
    despesas_acessorias numeric(14,2) DEFAULT 0 NOT NULL,
    valor_icms_st numeric(14,2) DEFAULT 0 NOT NULL,
    valor_total numeric(14,2) DEFAULT 0 NOT NULL,
    itens jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: orcamentos_agente; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orcamentos_agente (
    id uuid NOT NULL,
    user_id bigint NOT NULL,
    nome character varying(255) NOT NULL,
    codparc integer,
    itens jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(20) DEFAULT 'pronto'::character varying NOT NULL,
    erro text,
    linhas jsonb,
    codemp integer,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: orcamentos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.orcamentos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orcamentos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.orcamentos_id_seq OWNED BY public.orcamentos.id;


--
-- Name: order_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_submissions (
    id bigint NOT NULL,
    uuid character varying(64) NOT NULL,
    nunota integer,
    revisao integer DEFAULT 0 NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    origem character varying(10),
    codparc integer,
    codvend integer,
    nunota_principal integer,
    aguarda_complemento boolean DEFAULT false NOT NULL,
    enviado_em timestamp(0) without time zone
);


--
-- Name: order_submissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.order_submissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: order_submissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.order_submissions_id_seq OWNED BY public.order_submissions.id;


--
-- Name: paginas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paginas (
    id bigint NOT NULL,
    slug character varying(80) NOT NULL,
    titulo character varying(160) NOT NULL,
    conteudo text DEFAULT ''::text NOT NULL,
    publicada boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: paginas_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.paginas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: paginas_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.paginas_id_seq OWNED BY public.paginas.id;


--
-- Name: plate_lookups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plate_lookups (
    placa character varying(7) NOT NULL,
    payload jsonb NOT NULL,
    erro character varying(255),
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: product_favorites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_favorites (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    codprod integer NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: product_favorites_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.product_favorites_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: product_favorites_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.product_favorites_id_seq OWNED BY public.product_favorites.id;


--
-- Name: product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_images (
    codprod integer NOT NULL,
    indice smallint NOT NULL,
    object_key character varying(255) NOT NULL,
    bytes integer,
    etag character varying(64),
    modificado_em timestamp(0) without time zone,
    sincronizado_em timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: produto_medidas_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.produto_medidas_log (
    id bigint NOT NULL,
    codprod integer NOT NULL,
    user_id bigint,
    usuario character varying(255) NOT NULL,
    antes jsonb NOT NULL,
    depois jsonb NOT NULL,
    criado_em timestamp(0) without time zone DEFAULT now() NOT NULL
);


--
-- Name: produto_medidas_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.produto_medidas_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: produto_medidas_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.produto_medidas_log_id_seq OWNED BY public.produto_medidas_log.id;


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    chave character varying(60) NOT NULL,
    valor text,
    object_key character varying(255),
    mime character varying(60),
    bytes integer,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: user_integrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_integrations (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    type character varying(20) NOT NULL,
    erp_sync_id character varying(255),
    seller_code integer,
    erp_username character varying(255),
    meta json,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone
);


--
-- Name: user_integrations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_integrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_integrations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_integrations_id_seq OWNED BY public.user_integrations.id;


--
-- Name: user_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_permissions (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    permission character varying(60) NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: user_permissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_permissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_permissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_permissions_id_seq OWNED BY public.user_permissions.id;


--
-- Name: user_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_sessions (
    id uuid NOT NULL,
    user_id bigint NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    last_used_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ended_at timestamp(0) without time zone,
    codvend integer,
    token_hash character(64),
    dados jsonb
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    documento character varying(20),
    password character varying(255),
    remember_token character varying(100),
    email_verified_at timestamp(0) without time zone,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    verification_code character varying(255),
    verification_expires_at timestamp(0) without time zone,
    reset_password boolean DEFAULT false NOT NULL,
    released boolean DEFAULT true NOT NULL,
    role character varying(20) DEFAULT 'vendedor'::character varying NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: visit_registration_fotos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_registration_fotos (
    id bigint NOT NULL,
    registration_id bigint NOT NULL,
    object_key character varying(255) NOT NULL,
    mime character varying(60) NOT NULL,
    bytes integer NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: visit_registration_fotos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.visit_registration_fotos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: visit_registration_fotos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.visit_registration_fotos_id_seq OWNED BY public.visit_registration_fotos.id;


--
-- Name: visit_registrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_registrations (
    id bigint NOT NULL,
    seller_code integer NOT NULL,
    seller_name character varying(120) NOT NULL,
    codigo_cliente character varying(30) NOT NULL,
    regiao character varying(40) NOT NULL,
    cidade character varying(80) NOT NULL,
    cnpj character varying(14) NOT NULL,
    telefone_fixo character varying(20) NOT NULL,
    celular character varying(20) NOT NULL,
    email character varying(120) NOT NULL,
    responsavel_financeiro character varying(120) NOT NULL,
    tipo_cadastro character varying(10) NOT NULL,
    contrato_social boolean NOT NULL,
    observacoes character varying(1000) NOT NULL,
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: visit_registrations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.visit_registrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: visit_registrations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.visit_registrations_id_seq OWNED BY public.visit_registrations.id;


--
-- Name: visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visits (
    id bigint NOT NULL,
    seller_code integer NOT NULL,
    codparc integer,
    customer_name character varying(100) NOT NULL,
    phone character varying(20),
    scheduled_at timestamp(0) without time zone NOT NULL,
    status character varying(20) DEFAULT 'scheduled'::character varying NOT NULL,
    notes character varying(255),
    created_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: visits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.visits_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: visits_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.visits_id_seq OWNED BY public.visits.id;


--
-- Name: acesso_links id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.acesso_links ALTER COLUMN id SET DEFAULT nextval('public.acesso_links_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: banners id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banners ALTER COLUMN id SET DEFAULT nextval('public.banners_id_seq'::regclass);


--
-- Name: checkins codchk; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkins ALTER COLUMN codchk SET DEFAULT nextval('public.checkins_codchk_seq'::regclass);


--
-- Name: checkouts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkouts ALTER COLUMN id SET DEFAULT nextval('public.checkouts_id_seq'::regclass);


--
-- Name: exclusao_dados id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusao_dados ALTER COLUMN id SET DEFAULT nextval('public.exclusao_dados_id_seq'::regclass);


--
-- Name: frete_regras id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frete_regras ALTER COLUMN id SET DEFAULT nextval('public.frete_regras_id_seq'::regclass);


--
-- Name: mercadopago_payments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_payments ALTER COLUMN id SET DEFAULT nextval('public.mercadopago_payments_id_seq'::regclass);


--
-- Name: mercadopago_webhook_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_webhook_events ALTER COLUMN id SET DEFAULT nextval('public.mercadopago_webhook_events_id_seq'::regclass);


--
-- Name: meta_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meta_log ALTER COLUMN id SET DEFAULT nextval('public.meta_log_id_seq'::regclass);


--
-- Name: newsletter id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter ALTER COLUMN id SET DEFAULT nextval('public.newsletter_id_seq'::regclass);


--
-- Name: orcamentos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcamentos ALTER COLUMN id SET DEFAULT nextval('public.orcamentos_id_seq'::regclass);


--
-- Name: order_submissions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_submissions ALTER COLUMN id SET DEFAULT nextval('public.order_submissions_id_seq'::regclass);


--
-- Name: paginas id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paginas ALTER COLUMN id SET DEFAULT nextval('public.paginas_id_seq'::regclass);


--
-- Name: product_favorites id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_favorites ALTER COLUMN id SET DEFAULT nextval('public.product_favorites_id_seq'::regclass);


--
-- Name: produto_medidas_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.produto_medidas_log ALTER COLUMN id SET DEFAULT nextval('public.produto_medidas_log_id_seq'::regclass);


--
-- Name: user_integrations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_integrations ALTER COLUMN id SET DEFAULT nextval('public.user_integrations_id_seq'::regclass);


--
-- Name: user_permissions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_permissions ALTER COLUMN id SET DEFAULT nextval('public.user_permissions_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: visit_registration_fotos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_registration_fotos ALTER COLUMN id SET DEFAULT nextval('public.visit_registration_fotos_id_seq'::regclass);


--
-- Name: visit_registrations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_registrations ALTER COLUMN id SET DEFAULT nextval('public.visit_registrations_id_seq'::regclass);


--
-- Name: visits id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits ALTER COLUMN id SET DEFAULT nextval('public.visits_id_seq'::regclass);


--
-- Name: acesso_links acesso_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.acesso_links
    ADD CONSTRAINT acesso_links_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: banners banners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banners
    ADD CONSTRAINT banners_pkey PRIMARY KEY (id);


--
-- Name: carteira_vendedores carteira_vendedores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carteira_vendedores
    ADD CONSTRAINT carteira_vendedores_pkey PRIMARY KEY (codvend);


--
-- Name: checkin_foto checkin_foto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkin_foto
    ADD CONSTRAINT checkin_foto_pkey PRIMARY KEY (codchk);


--
-- Name: checkins checkins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkins
    ADD CONSTRAINT checkins_pkey PRIMARY KEY (codchk);


--
-- Name: checkouts checkouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkouts
    ADD CONSTRAINT checkouts_pkey PRIMARY KEY (id);


--
-- Name: customer_geo customer_geo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_geo
    ADD CONSTRAINT customer_geo_pkey PRIMARY KEY (codparc);


--
-- Name: erp_estoque erp_estoque_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.erp_estoque
    ADD CONSTRAINT erp_estoque_pkey PRIMARY KEY (codprod, codemp, codlocal);


--
-- Name: erp_fotos erp_fotos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.erp_fotos
    ADD CONSTRAINT erp_fotos_pkey PRIMARY KEY (codprod);


--
-- Name: erp_produtos erp_produtos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.erp_produtos
    ADD CONSTRAINT erp_produtos_pkey PRIMARY KEY (codprod);


--
-- Name: erp_vendedores erp_vendedores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.erp_vendedores
    ADD CONSTRAINT erp_vendedores_pkey PRIMARY KEY (codvend);


--
-- Name: exclusao_dados exclusao_dados_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusao_dados
    ADD CONSTRAINT exclusao_dados_pkey PRIMARY KEY (id);


--
-- Name: frete_regras frete_regras_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frete_regras
    ADD CONSTRAINT frete_regras_pkey PRIMARY KEY (id);


--
-- Name: mercadopago_orders mercadopago_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_orders
    ADD CONSTRAINT mercadopago_orders_pkey PRIMARY KEY (nunota);


--
-- Name: mercadopago_payments mercadopago_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_payments
    ADD CONSTRAINT mercadopago_payments_pkey PRIMARY KEY (id);


--
-- Name: mercadopago_test_orders mercadopago_test_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_test_orders
    ADD CONSTRAINT mercadopago_test_orders_pkey PRIMARY KEY (nunota);


--
-- Name: mercadopago_webhook_events mercadopago_webhook_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mercadopago_webhook_events
    ADD CONSTRAINT mercadopago_webhook_events_pkey PRIMARY KEY (id);


--
-- Name: meta_log meta_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meta_log
    ADD CONSTRAINT meta_log_pkey PRIMARY KEY (id);


--
-- Name: migrations_manuais migrations_manuais_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migrations_manuais
    ADD CONSTRAINT migrations_manuais_pkey PRIMARY KEY (nome);


--
-- Name: newsletter newsletter_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter
    ADD CONSTRAINT newsletter_pkey PRIMARY KEY (id);


--
-- Name: orcamentos_agente orcamentos_agente_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcamentos_agente
    ADD CONSTRAINT orcamentos_agente_pkey PRIMARY KEY (id);


--
-- Name: orcamentos orcamentos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcamentos
    ADD CONSTRAINT orcamentos_pkey PRIMARY KEY (id);


--
-- Name: order_submissions order_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_submissions
    ADD CONSTRAINT order_submissions_pkey PRIMARY KEY (id);


--
-- Name: paginas paginas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paginas
    ADD CONSTRAINT paginas_pkey PRIMARY KEY (id);


--
-- Name: plate_lookups plate_lookups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plate_lookups
    ADD CONSTRAINT plate_lookups_pkey PRIMARY KEY (placa);


--
-- Name: product_favorites product_favorites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_favorites
    ADD CONSTRAINT product_favorites_pkey PRIMARY KEY (id);


--
-- Name: product_images product_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (codprod, indice);


--
-- Name: produto_medidas_log produto_medidas_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.produto_medidas_log
    ADD CONSTRAINT produto_medidas_log_pkey PRIMARY KEY (id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (chave);


--
-- Name: user_integrations user_integrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_integrations
    ADD CONSTRAINT user_integrations_pkey PRIMARY KEY (id);


--
-- Name: user_permissions user_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_permissions
    ADD CONSTRAINT user_permissions_pkey PRIMARY KEY (id);


--
-- Name: user_sessions user_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: visit_registration_fotos visit_registration_fotos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_registration_fotos
    ADD CONSTRAINT visit_registration_fotos_pkey PRIMARY KEY (id);


--
-- Name: visit_registrations visit_registrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_registrations
    ADD CONSTRAINT visit_registrations_pkey PRIMARY KEY (id);


--
-- Name: visits visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_pkey PRIMARY KEY (id);


--
-- Name: acesso_links_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX acesso_links_token_hash_key ON public.acesso_links USING btree (token_hash);


--
-- Name: acesso_links_user_finalidade_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX acesso_links_user_finalidade_index ON public.acesso_links USING btree (user_id, finalidade);


--
-- Name: audit_log_nunota_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_nunota_index ON public.audit_log USING btree (nunota) WHERE (nunota IS NOT NULL);


--
-- Name: audit_log_user_id_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_user_id_created_at_index ON public.audit_log USING btree (user_id, created_at DESC);


--
-- Name: banners_slot_ordem_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX banners_slot_ordem_index ON public.banners USING btree (slot, ordem);


--
-- Name: checkin_foto_codparc_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkin_foto_codparc_index ON public.checkin_foto USING btree (codparc);


--
-- Name: checkin_foto_sha256_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkin_foto_sha256_index ON public.checkin_foto USING btree (sha256);


--
-- Name: checkins_codparc_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkins_codparc_registrado_em_index ON public.checkins USING btree (codparc, registrado_em DESC);


--
-- Name: checkins_codvend_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkins_codvend_registrado_em_index ON public.checkins USING btree (codvend, registrado_em DESC);


--
-- Name: checkins_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkins_registrado_em_index ON public.checkins USING btree (registrado_em DESC, codchk DESC);


--
-- Name: checkouts_codparc_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkouts_codparc_registrado_em_index ON public.checkouts USING btree (codparc, registrado_em DESC);


--
-- Name: checkouts_codvend_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkouts_codvend_registrado_em_index ON public.checkouts USING btree (codvend, registrado_em DESC);


--
-- Name: checkouts_registrado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkouts_registrado_em_index ON public.checkouts USING btree (registrado_em DESC, id DESC);


--
-- Name: customer_geo_origem_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_geo_origem_index ON public.customer_geo USING btree (origem);


--
-- Name: erp_estoque_sincronizado_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_estoque_sincronizado_idx ON public.erp_estoque USING btree (sincronizado_em);


--
-- Name: erp_produtos_atualizado_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_produtos_atualizado_idx ON public.erp_produtos USING btree (atualizado_em);


--
-- Name: erp_produtos_descr_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_produtos_descr_idx ON public.erp_produtos USING btree (descr_norm, codprod);


--
-- Name: erp_produtos_grupo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_produtos_grupo_idx ON public.erp_produtos USING btree (codgrupoprod);


--
-- Name: erp_produtos_origem_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_produtos_origem_idx ON public.erp_produtos USING btree (origem);


--
-- Name: erp_produtos_sem_peso_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_produtos_sem_peso_idx ON public.erp_produtos USING btree (codgrupoprod, codprod) WHERE (medidas_lidas AND (pesobruto IS NULL));


--
-- Name: erp_vendedores_origem_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX erp_vendedores_origem_idx ON public.erp_vendedores USING btree (origem);


--
-- Name: exclusao_dados_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exclusao_dados_created_at_index ON public.exclusao_dados USING btree (created_at);


--
-- Name: frete_regras_ativas_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frete_regras_ativas_idx ON public.frete_regras USING btree (codparctransp);


--
-- Name: mercadopago_orders_codparc_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_orders_codparc_created_at_index ON public.mercadopago_orders USING btree (codparc, created_at DESC);


--
-- Name: mercadopago_orders_status_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_orders_status_index ON public.mercadopago_orders USING btree (status);


--
-- Name: mercadopago_payments_codparc_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_payments_codparc_created_at_index ON public.mercadopago_payments USING btree (codparc, created_at DESC);


--
-- Name: mercadopago_payments_idempotency_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mercadopago_payments_idempotency_key_unique ON public.mercadopago_payments USING btree (idempotency_key);


--
-- Name: mercadopago_payments_mp_payment_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mercadopago_payments_mp_payment_id_unique ON public.mercadopago_payments USING btree (mp_payment_id);


--
-- Name: mercadopago_payments_nunota_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_payments_nunota_created_at_index ON public.mercadopago_payments USING btree (nunota, created_at DESC);


--
-- Name: mercadopago_payments_status_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_payments_status_index ON public.mercadopago_payments USING btree (status);


--
-- Name: mercadopago_test_orders_codparc_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_test_orders_codparc_created_at_index ON public.mercadopago_test_orders USING btree (codparc, created_at DESC);


--
-- Name: mercadopago_webhook_events_event_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mercadopago_webhook_events_event_key_unique ON public.mercadopago_webhook_events USING btree (event_key);


--
-- Name: mercadopago_webhook_events_mp_payment_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_webhook_events_mp_payment_id_index ON public.mercadopago_webhook_events USING btree (mp_payment_id, received_at DESC);


--
-- Name: mercadopago_webhook_events_nunota_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mercadopago_webhook_events_nunota_index ON public.mercadopago_webhook_events USING btree (nunota, received_at DESC);


--
-- Name: meta_log_codvend_mes_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX meta_log_codvend_mes_idx ON public.meta_log USING btree (codvend, mes, criado_em DESC);


--
-- Name: newsletter_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX newsletter_created_at_index ON public.newsletter USING btree (created_at);


--
-- Name: newsletter_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX newsletter_email_key ON public.newsletter USING btree (email);


--
-- Name: orcamentos_agente_status_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcamentos_agente_status_index ON public.orcamentos_agente USING btree (status) WHERE ((status)::text = 'processando'::text);


--
-- Name: orcamentos_agente_user_id_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcamentos_agente_user_id_created_at_index ON public.orcamentos_agente USING btree (user_id, created_at DESC);


--
-- Name: orcamentos_codparc_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcamentos_codparc_created_at_index ON public.orcamentos USING btree (codparc, created_at DESC);


--
-- Name: orcamentos_codvend_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcamentos_codvend_created_at_index ON public.orcamentos USING btree (codvend, created_at DESC);


--
-- Name: order_submissions_nunota_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_submissions_nunota_idx ON public.order_submissions USING btree (nunota);


--
-- Name: order_submissions_pendentes_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_submissions_pendentes_idx ON public.order_submissions USING btree (codparc, codvend) WHERE ((enviado_em IS NULL) AND (nunota IS NOT NULL));


--
-- Name: order_submissions_uuid_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX order_submissions_uuid_unique ON public.order_submissions USING btree (uuid);


--
-- Name: paginas_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paginas_slug_key ON public.paginas USING btree (slug);


--
-- Name: product_favorites_user_id_codprod_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_favorites_user_id_codprod_unique ON public.product_favorites USING btree (user_id, codprod);


--
-- Name: product_favorites_user_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_favorites_user_id_index ON public.product_favorites USING btree (user_id);


--
-- Name: product_images_sincronizado_em_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_images_sincronizado_em_index ON public.product_images USING btree (sincronizado_em);


--
-- Name: produto_medidas_log_codprod_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX produto_medidas_log_codprod_idx ON public.produto_medidas_log USING btree (codprod, criado_em DESC);


--
-- Name: user_integrations_type_erp_sync_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_integrations_type_erp_sync_id_index ON public.user_integrations USING btree (type, erp_sync_id);


--
-- Name: user_integrations_type_seller_code_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_integrations_type_seller_code_index ON public.user_integrations USING btree (type, seller_code);


--
-- Name: user_integrations_user_id_type_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_integrations_user_id_type_unique ON public.user_integrations USING btree (user_id, type);


--
-- Name: user_permissions_user_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_permissions_user_id_index ON public.user_permissions USING btree (user_id);


--
-- Name: user_permissions_user_id_permission_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_permissions_user_id_permission_unique ON public.user_permissions USING btree (user_id, permission);


--
-- Name: user_sessions_token_hash_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_sessions_token_hash_unique ON public.user_sessions USING btree (token_hash);


--
-- Name: user_sessions_user_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_sessions_user_id_index ON public.user_sessions USING btree (user_id);


--
-- Name: users_documento_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_documento_unique ON public.users USING btree (documento);


--
-- Name: users_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_unique ON public.users USING btree (email);


--
-- Name: users_role_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_role_index ON public.users USING btree (role);


--
-- Name: visit_registration_fotos_registration_id_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_registration_fotos_registration_id_index ON public.visit_registration_fotos USING btree (registration_id);


--
-- Name: visit_registrations_cnpj_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_registrations_cnpj_index ON public.visit_registrations USING btree (cnpj);


--
-- Name: visit_registrations_seller_code_created_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_registrations_seller_code_created_at_index ON public.visit_registrations USING btree (seller_code, created_at);


--
-- Name: visits_codparc_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_codparc_index ON public.visits USING btree (codparc);


--
-- Name: visits_seller_code_scheduled_at_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_seller_code_scheduled_at_index ON public.visits USING btree (seller_code, scheduled_at);


--
-- Name: acesso_links acesso_links_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.acesso_links
    ADD CONSTRAINT acesso_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: audit_log audit_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_favorites product_favorites_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_favorites
    ADD CONSTRAINT product_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: user_integrations user_integrations_user_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_integrations
    ADD CONSTRAINT user_integrations_user_id_foreign FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_permissions user_permissions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_permissions
    ADD CONSTRAINT user_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: user_sessions user_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: visit_registration_fotos visit_registration_fotos_registration_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_registration_fotos
    ADD CONSTRAINT visit_registration_fotos_registration_id_fkey FOREIGN KEY (registration_id) REFERENCES public.visit_registrations(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


