import { Injectable, NotFoundException } from '@nestjs/common';
import { CatalogoErpService, TabelaPrecoErp } from '../catalogo-erp/catalogo-erp.service';

@Injectable()
export class PriceTableService {
  constructor(private readonly erp: CatalogoErpService) {}

  async findByCode(codtab: number) {
    // Vigência mais recente até hoje (TabelaPreco pelo loadRecords).
    const tabela = await this.erp.tabelaVigente(codtab);

    // A antiga devolvia {} quando não achava, e o app estourava FormatException
    // em num.parse(null) — sem mensagem. 404 cai no tratamento de erro dele.
    if (!tabela) {
      throw new NotFoundException(`Tabela de preço ${codtab} não encontrada`);
    }

    return this.format(tabela);
  }

  /** O app lê `nutab` direto num campo String: número aqui derruba o login. */
  private format(tabela: TabelaPrecoErp) {
    return {
      codtab: Number(tabela.codtab),
      nutab: String(tabela.nutab),
      dtvigor: tabela.dtvigor,
      percentual: tabela.percentual,
    };
  }
}
