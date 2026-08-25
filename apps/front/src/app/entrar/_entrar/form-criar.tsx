'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Buildings,
  EnvelopeSimple,
  LockKey,
  MapPin,
  Phone,
  Eye,
  EyeSlash,
} from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Checkbox } from '@/components/ui/Checkbox';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';
import { mascaraCep, mascaraCnpj, mascaraTel, soDigitos } from './mascaras';

type CepApi = {
  cep: string;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
};

type CadastroResposta = { detalhes: string };

export function FormCriar({ irParaLogin }: { irParaLogin?: () => void }) {
  const router = useRouter();
  const [cnpj, setCnpj] = useState('');
  const [razao, setRazao] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [cep, setCep] = useState('');
  const [endereco, setEndereco] = useState('');
  const [numero, setNumero] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');
  const [cepTravado, setCepTravado] = useState(false);
  const [cepAviso, setCepAviso] = useState<string | null>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [termos, setTermos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [cnpjAviso, setCnpjAviso] = useState<string | null>(null);
  const [cnpjJaExiste, setCnpjJaExiste] = useState(false);
  const [checandoCnpj, setChecandoCnpj] = useState(false);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);

  function limparEndereco() {
    setEndereco('');
    setBairro('');
    setCidade('');
    setUf('');
    setCepTravado(false);
    setCepAviso(null);
  }

  /**
   * Resolve o CEP e preenche o endereço.
   *
   * Os quatro campos ficam somente-leitura porque o cadastro **não os envia**:
   * o `CreateCustomerDto` da API tem só `postal_code`, `address_number` e
   * `complement` — quem deriva logradouro, bairro, cidade e UF é o ERP, a
   * partir do CEP. Deixar digitar seria mentira: o valor seria descartado, e
   * mandá-lo junto derrubaria a request no `forbidNonWhitelisted`.
   */
  /**
   * Diz na hora se o CNPJ já tem conta ou nem é cliente.
   *
   * Antes, isso só aparecia depois de preencher o formulário inteiro e clicar
   * em "Criar": a API recusa com "Usuário já cadastrado" e a tela voltava. A
   * consulta leva ~2s (vai ao ERP), então roda em segundo plano enquanto a
   * pessoa continua preenchendo — não trava nada.
   */
  async function checarCnpj(valor: string) {
    const digits = soDigitos(valor);
    if (digits.length !== 14) {
      setCnpjAviso(null);
      return;
    }

    setChecandoCnpj(true);
    setCnpjAviso(null);
    setCnpjJaExiste(false);
    try {
      // A rota é binária: 200 = já tem conta, 404 = livre para cadastrar.
      // Por isso o sucesso aqui é a má notícia.
      await apiClient<{ detalhes: string }>(`/user/exists/${digits}`);
      setCnpjJaExiste(true);
    } catch (err) {
      const { status } = deApi(err);
      // 404 é o caminho bom: ninguém cadastrou esse CNPJ ainda.
      if (status !== 404) setCnpjAviso('Não foi possível conferir o CNPJ agora.');
    } finally {
      setChecandoCnpj(false);
    }
  }

  async function buscarCep(valor?: string) {
    // Recebe o valor por parâmetro quando vem do onChange: naquele instante o
    // state ainda tem o CEP anterior.
    const digits = soDigitos(valor ?? cep);

    if (digits.length !== 8) {
      // Só avisa se a pessoa já escreveu algo — campo intocado não é erro.
      if (digits.length > 0) setCepAviso('O CEP precisa ter 8 dígitos.');
      return;
    }

    setCepAviso(null);
    setBuscandoCep(true);
    try {
      const end = await apiClient<CepApi>(`/customers/cep/${digits}`);
      setEndereco(end.logradouro ?? '');
      setBairro(end.bairro ?? '');
      setCidade(end.cidade ?? '');
      setUf(end.uf ?? '');
      setCepTravado(true);
    } catch (err) {
      limparEndereco();
      const { message, status } = deApi(err);
      // O ERP não devolve 404 para CEP inexistente — ele resolve pelo mais
      // próximo. Então 404 aqui é defensivo; o caso real é endereço errado,
      // e quem avisa é o texto de conferência abaixo do campo.
      setCepAviso(status === 404 ? 'CEP não encontrado.' : message);
    } finally {
      setBuscandoCep(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!termos) {
      setGeral('Aceite os termos para criar a conta.');
      return;
    }
    const documento = soDigitos(cnpj);
    if (documento.length !== 14) {
      setFields({ cgc_cpf: ['CNPJ deve ter 14 dígitos'] });
      return;
    }
    if (soDigitos(cep).length !== 8) {
      setFields({ postal_code: ['CEP deve ter 8 dígitos'] });
      return;
    }
    setEnviando(true);
    if (cnpjJaExiste) {
      setGeral('Este CNPJ já tem conta. Entre com o CNPJ e a senha.');
      return;
    }

    setGeral(null);
    setFields(null);
    const cadastro: Record<string, string> = {
      name: razao.trim(),
      document: documento,
      person_type: 'J',
      postal_code: soDigitos(cep),
    };
    if (razao.trim()) cadastro.corporate_name = razao.trim();
    if (email.trim()) cadastro.email = email.trim();
    const fone = soDigitos(whatsapp);
    if (fone) cadastro.phone = fone;
    if (numero.trim()) cadastro.address_number = numero.trim().slice(0, 6);

    try {
      await apiClient<CadastroResposta>('/user', {
        method: 'POST',
        body: {
          cgc_cpf: documento,
          password: senha,
          cadastro,
        },
      });
      // A conta nasce pendente: o POST manda um código de 6 dígitos para o
      // e-mail do parceiro no ERP, e só depois de confirmá-lo o login libera.
      router.push(`/entrar/verificar?cnpj=${documento}`);
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
      <span className="inline-flex w-fit rounded-pill bg-accent-soft px-3 py-1 text-[10px] font-extrabold tracking-[0.12em] text-accent-ink">
        EXCLUSIVO PESSOA JURÍDICA
      </span>

      <Campo
        label="CNPJ"
        name="cgc_cpf"
        inputMode="numeric"
        autoComplete="off"
        value={cnpj}
        onChange={(ev) => {
          const novo = mascaraCnpj(ev.target.value);
          setCnpj(novo);
          void checarCnpj(novo);
        }}
        icon={<Buildings size={18} />}
        mono
        error={
          cnpjJaExiste
            ? 'CNPJ já cadastrado.'
            : campoErro(fields, 'cgc_cpf', 'document')
        }
        hint={checandoCnpj ? 'Conferindo o CNPJ…' : (cnpjAviso ?? undefined)}
        required
      />

      {/* Avisar sem dar a saída faz a pessoa ficar presa no formulário. */}
      {cnpjJaExiste && irParaLogin ? (
        <button
          type="button"
          onClick={irParaLogin}
          className="-mt-2 w-fit text-[13px] font-bold text-accent underline"
        >
          Entrar com este CNPJ
        </button>
      ) : null}

      <Campo
        label="Razão social"
        name="name"
        autoComplete="organization"
        value={razao}
        onChange={(ev) => setRazao(ev.target.value)}
        error={campoErro(fields, 'name', 'corporate_name')}
        required
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo
          label="E-mail"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(ev) => setEmail(ev.target.value)}
          icon={<EnvelopeSimple size={18} />}
          error={campoErro(fields, 'email')}
          required
        />
        <Campo
          label="WhatsApp"
          name="phone"
          inputMode="tel"
          autoComplete="tel"
          value={whatsapp}
          onChange={(ev) => setWhatsapp(mascaraTel(ev.target.value))}
          icon={<Phone size={18} />}
          error={campoErro(fields, 'phone')}
        />
      </div>

      <Campo
        label="Senha"
        name="password"
        type={mostrar ? 'text' : 'password'}
        autoComplete="new-password"
        minLength={8}
        value={senha}
        onChange={(ev) => setSenha(ev.target.value)}
        icon={<LockKey size={18} />}
        error={campoErro(fields, 'password')}
        required
        right={
          <button
            type="button"
            onClick={() => setMostrar((v) => !v)}
            aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
            className="flex size-9 items-center justify-center text-muted-2 hover:text-ink-2"
          >
            {mostrar ? <EyeSlash size={18} /> : <Eye size={18} />}
          </button>
        }
      />

      <p className="mt-1 font-mono text-[11px] font-bold uppercase tracking-[0.20em] text-accent">
        Endereço da empresa
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[128px_1fr]">
        <Campo
          label="CEP"
          name="postal_code"
          inputMode="numeric"
          autoComplete="postal-code"
          value={cep}
          onChange={(ev) => {
            const novo = mascaraCep(ev.target.value);
            setCep(novo);
            limparEndereco();
            // Dispara ao completar o CEP, não ao sair do campo: no onBlur a
            // pessoa digitava os 8 dígitos e nada acontecia até clicar fora,
            // o que parece travamento. A consulta leva ~0,1s.
            if (soDigitos(novo).length === 8) void buscarCep(novo);
          }}
          onBlur={() => void buscarCep()}
          icon={<MapPin size={18} />}
          mono
          error={campoErro(fields, 'postal_code')}
          required
        />
        <Campo
          label="Endereço"
          name="logradouro"
          value={endereco}
          readOnly
          tabIndex={-1}
          placeholder={
            buscandoCep ? 'Buscando…' : cepTravado ? undefined : 'Preenchido pelo CEP'
          }
        />
      </div>
      <p className="text-[12px] text-muted">
        {cepAviso ??
          (cepTravado
            ? 'Confira se o endereço bate. Ele vem do CEP — se estiver errado, corrija o CEP.'
            : 'Logradouro, bairro, cidade e UF são preenchidos pelo CEP.')}
      </p>

      <div className="grid grid-cols-2 gap-3 loja:grid-cols-[72px_1fr_1fr_56px]">
        <Campo
          label="Nº"
          name="address_number"
          value={numero}
          onChange={(ev) => setNumero(ev.target.value.slice(0, 6))}
          error={campoErro(fields, 'address_number')}
        />
        <Campo label="Bairro" name="bairro" value={bairro} readOnly tabIndex={-1} />
        <Campo label="Cidade" name="cidade" value={cidade} readOnly tabIndex={-1} />
        <Campo label="UF" name="uf" value={uf} readOnly tabIndex={-1} />
      </div>

      {/* Sem URL de termos na API — o check só trava o submit no cliente. */}
      <Checkbox
        checked={termos}
        onChange={setTermos}
        label="Li e aceito os termos de uso"
      />

      {geral ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
          {geral}
        </p>
      ) : null}

      <BotaoPrimario disabled={enviando || !termos}>
        {enviando ? 'Criando…' : 'Criar conta PJ'}
      </BotaoPrimario>
    </form>
  );
}
