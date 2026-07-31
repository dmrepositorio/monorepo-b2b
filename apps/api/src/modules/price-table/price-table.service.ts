import { Injectable, NotFoundException } from '@nestjs/common';
import { SankhyaRepository, TabelaPreco } from '../sankhya/sankhya.repository';

@Injectable()
export class PriceTableService {
  constructor(private readonly repo: SankhyaRepository) {}

  async findByCode(codtab: number) {
    const tabela = await this.repo.findTabelaPreco(codtab);

    // A antiga devolvia {} quando não achava, e o app estourava FormatException
    // em num.parse(null) — sem mensagem. 404 cai no tratamento de erro dele.
    if (!tabela) {
      throw new NotFoundException(`Tabela de preço ${codtab} não encontrada`);
    }

    return this.format(tabela);
  }

  /** O app lê `nutab` direto num campo String: número aqui derruba o login. */
  private format(tabela: TabelaPreco) {
    return {
      codtab: Number(tabela.codtab),
      nutab: String(tabela.nutab),
      dtvigor: tabela.dtvigor,
      percentual: tabela.percentual,
    };
  }
}
