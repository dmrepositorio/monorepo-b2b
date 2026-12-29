import Link from 'next/link';
import { LogoMarca } from '@/components/layout/LogoMarca';
import { carregarMarca } from '@/lib/api/marca';
import { carregarPaginasRodape } from '@/lib/api/paginas';
import {
  Barcode,
  Clock,
  FacebookLogo,
  InstagramLogo,
  LinkedinLogo,
  LockKey,
  Phone,
  PixLogo,
  ShieldCheck,
  YoutubeLogo,
} from '@phosphor-icons/react/dist/ssr';

/**
 * Rodapé — cinco colunas em `1.35fr 1fr 1.15fr 1fr 1.2fr`, com barra inferior
 * separada por filete. Todas as medidas saem do arquivo do design
 * (`.design/telas/Social Distribuidora Home.dc.html`).
 *
 * Os links de Ajuda ainda não têm página; ficam apontando para a home até
 * existirem, em vez de virarem âncora morta.
 */

const AJUDA = [
  { label: 'Este site é seguro?', href: '/' },
  { label: 'Pagamento', href: '/' },
  { label: 'Trocas e devoluções', href: '/garantia' },
  { label: 'Privacidade', href: '/privacidade' },
  { label: 'Exclusão de dados', href: '/excluir-dados' },
];

const PAGAMENTOS = ['Visa', 'Mastercard', 'Elo', 'Hipercard', 'Amex'];

const REDES = [
  { nome: 'Facebook', Icone: FacebookLogo },
  { nome: 'Instagram', Icone: InstagramLogo },
  { nome: 'LinkedIn', Icone: LinkedinLogo },
  { nome: 'YouTube', Icone: YoutubeLogo },
];

const TITULO_COLUNA =
  'mb-4 text-[12.5px] font-extrabold uppercase tracking-[.12em] text-ink';

const SELO =
  'inline-flex items-center gap-2 rounded-[10px] border border-line px-3 py-2 text-[12.5px] text-ink-2';

const BANDEIRA =
  'inline-flex items-center gap-1.5 rounded-[8px] border border-line px-2.5 py-[5px] text-[11.5px] font-semibold tracking-[.04em] text-ink-2';

export type FooterProps = {
  /**
   * `short` é o rodapé da área de login: uma barra só, com © e os dois selos
   * de segurança. É o que o arquivo `Login e Cadastro PJ.dc.html` desenha.
   */
  variant?: 'full' | 'short';
};

export async function Footer({ variant = 'full' }: FooterProps) {
  // Componente de servidor, então lê a marca direto — não precisa do provider.
  const { logoUrl, logoRodapeUrl, nome, slogan, telefone, sobre, propria } =
    await carregarMarca();
  const ano = new Date().getFullYear();

  if (variant === 'short') {
    return (
      <footer className="border-t border-white/[.08] bg-dark-3">
        <div className="mx-auto flex max-w-container flex-col items-center justify-between gap-4 px-6 py-4 loja:flex-row">
          <span className="text-[12px] text-[#6E747E]">
            © {ano} {nome}
            {slogan ? ` — ${slogan}` : ''}
          </span>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#8B929C]">
              <ShieldCheck size={14} weight="fill" color="#0FA45C" />
              Ambiente seguro
            </span>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#8B929C]">
              <LockKey size={14} weight="fill" color="#0FA45C" />
              SSL · Let&apos;s Encrypt
            </span>
          </div>
        </div>
      </footer>
    );
  }

  // Páginas institucionais marcadas no painel entram no rodapé, depois dos
  // links fixos e sem repetir um endereço que já esteja ali.
  const paginasRodape = await carregarPaginasRodape();
  const ajudaFixaHrefs = new Set(AJUDA.map((a) => a.href));
  const linksAjuda = [
    ...AJUDA,
    ...paginasRodape
      .filter((p) => !ajudaFixaHrefs.has(`/${p.slug}`))
      .map((p) => ({ label: p.titulo, href: `/${p.slug}` })),
  ];

  return (
    <footer className="border-t border-line bg-white text-ink-2">
      <div className="mx-auto grid max-w-container gap-8 px-4 pt-8 sm:grid-cols-2 sm:px-6 loja:grid-cols-[1.35fr_1fr_1.15fr_1fr_1.2fr] loja:pt-[40px]">
        <div>
          {/* Mesmo logo do cabeçalho; sem ele, a marca desenhada no design. */}
          <LogoMarca
            logoUrl={logoUrl ?? logoRodapeUrl}
            nome={nome}
            propria={propria}
            className="h-[72px] w-auto max-w-[200px] object-contain"
          />
          <p className="mt-4 max-w-[250px] text-[13px] leading-[1.65] text-muted">
            {sobre}
          </p>
        </div>

        <div>
          <div className={TITULO_COLUNA}>Ajuda</div>
          <div className="flex flex-col gap-[11px]">
            {linksAjuda.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="text-[13.5px] text-ink-2 transition-colors hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        <div>
          <div className={TITULO_COLUNA}>Atendimento</div>
          <div className="flex flex-col gap-[11px] text-[13.5px] text-ink-2">
            <span className="flex items-center gap-2">
              <Clock size={15} color="#6E747E" />
              Segunda a sexta · 08h às 18h
            </span>
            <span className="flex items-center gap-2">
              <Clock size={15} color="#6E747E" />
              Sábado · 08h às 12h
            </span>
          </div>
          {telefone ? (
          <div className="mt-4 flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-accent">
              <Phone size={17} weight="fill" color="#FFFFFF" />
            </span>
            <span>
              <span className="block text-[11px] text-muted">
                Central de atendimento
              </span>
              <span className="block text-[15.5px] font-extrabold tracking-[.02em] text-ink">
                {telefone}
              </span>
            </span>
          </div>
          ) : null}
        </div>

        <div>
          <div className={TITULO_COLUNA}>Segurança</div>
          <div className="flex flex-col items-start gap-2.5">
            <span className={SELO}>
              <ShieldCheck size={15} weight="fill" color="#0FA45C" />
              Google Safe Browsing
            </span>
            <span className={SELO}>
              <LockKey size={15} weight="fill" color="#0FA45C" />
              Let&apos;s Encrypt · SSL
            </span>
          </div>
        </div>

        <div>
          <div className={TITULO_COLUNA}>Formas de pagamento</div>
          <div className="flex flex-wrap gap-2">
            {PAGAMENTOS.map((p) => (
              <span key={p} className={BANDEIRA}>
                {p}
              </span>
            ))}
            <span className={BANDEIRA}>
              <PixLogo size={13} color="#32BCAD" />
              Pix
            </span>
            <span className={BANDEIRA}>
              <Barcode size={13} />
              Boleto
            </span>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-11 flex max-w-container flex-col items-center justify-between gap-5 border-t border-line px-6 py-[18px] loja:flex-row">
        <span className="text-[12.5px] text-muted">
          © {ano} {nome}
          {slogan ? ` — ${slogan}` : ''}
        </span>
        <div className="flex gap-2">
          {REDES.map(({ nome, Icone }) => (
            <Link
              key={nome}
              href="/"
              title={nome}
              aria-label={nome}
              className="flex h-[34px] w-[34px] items-center justify-center rounded-pill border border-line text-ink-2 transition-colors hover:border-disabled hover:bg-warm-2 hover:text-ink"
            >
              <Icone size={16} />
            </Link>
          ))}
        </div>
      </div>
    </footer>
  );
}
