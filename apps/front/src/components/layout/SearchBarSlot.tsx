'use client';

import { usePathname } from 'next/navigation';
import { SearchBar } from './SearchBar';

/** Home coloca a busca depois do hero. Outras rotas ficam abaixo do header. */
export function SearchBarSlot() {
  const pathname = usePathname();
  if (pathname === '/') return null;
  return <SearchBar />;
}
