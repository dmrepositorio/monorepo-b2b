import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarrosselBanners } from './carrossel-banners';

const banners = [
  { id: 1, url: 'https://x/1', url_celular: 'https://x/1c', titulo: 'Baterias', link: '/busca?q=bateria' },
  { id: 2, url: 'https://x/2', url_celular: null, titulo: 'Garfos', link: null },
];
const visivel = () =>
  document.querySelector('[aria-roledescription="slide"][aria-hidden="false"]')?.getAttribute('aria-label');
const passar = (s: number) => act(() => void vi.advanceTimersByTime(s * 1000));
let reduzir = false;

describe('CarrosselBanners', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reduzir = false;
    window.matchMedia = ((q: string) => ({ matches: reduzir && q.includes('reduced-motion') })) as never;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('troca no tempo escolhido e volta ao começo', () => {
    render(<CarrosselBanners banners={banners} segundos={4} />);
    expect(visivel()).toBe('1 de 2: Baterias');
    passar(3.9);
    expect(visivel()).toBe('1 de 2: Baterias');
    passar(0.2);
    expect(visivel()).toBe('2 de 2: Garfos');
    passar(4.1);
    expect(visivel()).toBe('1 de 2: Baterias');
  });

  it('para com o mouse em cima e no botão de pausa', () => {
    render(<CarrosselBanners banners={banners} segundos={4} />);
    const area = screen.getByRole('region', { name: 'Destaques' });
    fireEvent.mouseEnter(area);
    passar(20);
    expect(visivel()).toContain('Baterias');
    fireEvent.mouseLeave(area);
    fireEvent.click(screen.getByRole('button', { name: 'Parar os destaques' }));
    passar(20);
    expect(visivel()).toContain('Baterias');
    fireEvent.click(screen.getByRole('button', { name: 'Girar os destaques' }));
    passar(4.1);
    expect(visivel()).toContain('Garfos');
  });

  it('com movimento reduzido não gira sozinho, mas dá para trocar', () => {
    reduzir = true;
    render(<CarrosselBanners banners={banners} segundos={4} />);
    passar(20);
    expect(visivel()).toContain('Baterias');
    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }));
    expect(visivel()).toContain('Garfos');
  });

  it('deslizar o dedo troca a arte', () => {
    render(<CarrosselBanners banners={banners} segundos={4} />);
    const area = screen.getByRole('region', { name: 'Destaques' });
    fireEvent.touchStart(area, { touches: [{ clientX: 200 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 100 }] });
    expect(visivel()).toContain('Garfos');
  });

  it('uma arte só não tem controles; o celular recebe o recorte próprio', () => {
    const { container } = render(<CarrosselBanners banners={banners.slice(0, 1)} segundos={4} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelector('source')?.getAttribute('srcset')).toBe('https://x/1c');
  });
});
