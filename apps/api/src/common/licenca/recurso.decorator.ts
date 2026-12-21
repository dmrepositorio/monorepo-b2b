import { SetMetadata } from '@nestjs/common';
import type { Recurso } from './recursos.catalog';

export const RECURSOS_KEY = 'recursosExigidos';

/**
 * A rota só responde se a instância tiver o recurso liberado.
 *
 * Vale também para rota pública (catálogo aberto, auto-cadastro): o recurso é
 * da instância, não de quem chama. Mais de um = precisa de todos.
 */
export const ExigeRecurso = (...recursos: Recurso[]) => SetMetadata(RECURSOS_KEY, recursos);
