'use client';

import { FormEvent, useState } from 'react';
import { EnvelopeSimple } from '@phosphor-icons/react';

export function Newsletter() {
  const [email, setEmail] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);

  function enviar(e: FormEvent) {
    e.preventDefault();
    // Newsletter não tem endpoint — não fingimos o cadastro.
    setAviso('Ainda não coletamos e-mail por aqui.');
  }

  return (
    <section
      aria-labelledby="home-newsletter"
      className="rounded-card-lg bg-accent px-8 py-10 text-white loja:px-12"
    >
      <div className="grid items-center gap-8 loja:grid-cols-2">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.20em] text-white/80">
            Newsletter
          </p>
          <h2
            id="home-newsletter"
            className="mt-2 text-[26px] font-black italic uppercase tracking-[-0.01em]"
          >
            Fique por dentro
          </h2>
          <p className="mt-2 max-w-md text-[14px] text-white/85">
            Novidades de linha e disponibilidade — quando a lista existir,
            entra neste bloco.
          </p>
        </div>

        <form onSubmit={enviar} className="flex flex-col gap-2">
          <label htmlFor="home-newsletter-email" className="sr-only">
            E-mail
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <EnvelopeSimple
                size={18}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
              />
              <input
                id="home-newsletter-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="E-mail da empresa"
                className="h-12 w-full rounded-control bg-white pl-10 pr-4 text-[14px] text-ink outline-none placeholder:text-muted-2"
              />
            </div>
            <button
              type="submit"
              className="h-12 shrink-0 rounded-control bg-dark-2 px-5 text-[13px] font-bold text-white transition hover:bg-dark"
            >
              Quero receber
            </button>
          </div>
          {aviso ? (
            <p className="text-[12.5px] text-white/90" role="status">
              {aviso}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
