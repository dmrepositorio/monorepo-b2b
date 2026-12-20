import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LogoMarca, LOGO_SOCIAL } from './LogoMarca';

afterEach(cleanup);

describe('LogoMarca', () => {
  it('usa o logo enviado no painel, em qualquer instância', () => {
    render(<LogoMarca logoUrl="/api/settings/logo?v=2" nome="SV Assistec" propria />);
    expect(screen.getByRole('img', { name: 'SV Assistec' }).getAttribute('src')).toBe(
      '/api/settings/logo?v=2',
    );
  });

  it('sem logo, a Social continua com o desenho dela', () => {
    render(<LogoMarca logoUrl={null} nome="Social Distribuidora" propria={false} />);
    expect(screen.getByRole('img').getAttribute('src')).toBe(LOGO_SOCIAL);
  });

  it('sem logo, outra empresa ganha a marca desenhada e nunca o logo da Social', () => {
    const { container } = render(<LogoMarca logoUrl={null} nome="SV Assistec" propria />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('logo-social');
    expect(screen.getByText('SV Assistec')).toBeTruthy();
    expect(screen.getByText('S')).toBeTruthy();
  });
});
