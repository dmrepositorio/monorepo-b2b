'use client';

import { WhatsappLogo } from '@phosphor-icons/react';

/**
 * FAB de ajuda. O número do WhatsApp não existe na API — o botão aparece
 * porque o design exige, mas o href fica vazio até haver fonte.
 */
export function HelpFab() {
  return (
    <a
      href="#"
      onClick={(e) => e.preventDefault()}
      aria-label="Preciso de ajuda"
      className="fixed bottom-6 right-6 z-40 flex items-center gap-3 transition hover:scale-[1.06]"
    >
      <span className="hidden rounded-pill bg-white px-4 py-2 text-[13px] font-bold text-ink shadow-float loja:inline">
        Preciso de ajuda
      </span>
      <span className="flex size-[54px] items-center justify-center rounded-pill bg-whatsapp text-white shadow-fab">
        <WhatsappLogo size={28} weight="fill" />
      </span>
    </a>
  );
}
