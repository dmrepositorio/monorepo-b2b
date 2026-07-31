import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marca rota como anônima (ignora autenticação por API key).
 * Mantido para seguir o mesmo padrão das APIs Nest do workspace.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

