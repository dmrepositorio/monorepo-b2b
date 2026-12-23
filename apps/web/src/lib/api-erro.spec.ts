import { AxiosError } from 'axios';
import { expect, it } from 'vitest';
import { apiErrorMessage } from './api';

it('queda de rede: mensagem para quem usa, sem comando de desenvolvedor', () => {
  const msg = apiErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK'));
  expect(msg).toContain('Sem conexão');
  expect(msg).not.toMatch(/pnpm|8001/);
});
