import {
  formatCurrency,
  roundCurrency,
  isDateInPeriod,
  isConvenioDetalhe,
  getHonorarioInPeriod,
  migrateLegacyPayment,
  getInstallmentPeriods,
  getExamAllocationInPeriod,
  sanitizeCsvCell,
  downloadBlob,
} from './helpers';
import { calculateAllDoctorsRepasseInPeriod } from './repasseCalculation';
import { getConvenioValorInPeriod } from './storage/convenios';

/**
 * Consolidates full financial statements (DRE, Revenue, Deductions, Medical Repasses, Operational Expenses)
 * for a specific acquisition period.
 *
 * @param {object} data - Object containing collections: { exames, examesConvenio, fluxoCaixa, detalhesExames, folhaPagamento, medicos, repassesAjustes }
 * @param {object} period - The acquisition period { start, end, label }
 * @returns {object} Consolidated financial report
 */
export function getConsolidatedFinancialReport(data = {}, period) {
  if (!period) return null;

  const exames = data.exames || [];
  const examesConvenio = data.examesConvenio || [];
  const fluxoCaixa = data.fluxoCaixa || [];
  const detalhesExames = data.detalhesExames || [];
  const folhaPagamento = data.folhaPagamento || [];

  // 1. Exames Particulares
  const examesParticularesRealizados = exames.filter((e) => isDateInPeriod(e.data, period));

  let faturamentoParticulares = 0;
  let deducoesTaxasCartao = 0;
  let deducoesImpostosNF = 0;
  let custosBiopsias = 0;
  let custosAcessorios = 0;
  let custosAnestesistas = 0;
  let honorariosParticulares = 0;
  let receitaClinicaParticulares = 0;

  const meiosDePagamento = {
    credito: { label: 'Cartão de Crédito', valor: 0, transacoes: 0 },
    debito: { label: 'Cartão de Débito', valor: 0, transacoes: 0 },
    pix: { label: 'PIX', valor: 0, transacoes: 0 },
    dinheiro: { label: 'Dinheiro', valor: 0, transacoes: 0 },
    transferencia: { label: 'Transferência Bancária', valor: 0, transacoes: 0 },
    outros: { label: 'Outros Meios', valor: 0, transacoes: 0 },
  };

  detalhesExames.forEach((exam) => {
    // Skip if it is a synchronized convenio record (convenios are handled in the convenio section)
    if (isConvenioDetalhe(exam)) return;

    const pagamentos = migrateLegacyPayment(exam);

    let parcelasNoPeriodo = 0;
    let valorRecebidoNoPeriodo = 0;

    for (const pag of pagamentos) {
      const n = Math.max(1, Number(pag.parcelas) || 1);
      const periods = getInstallmentPeriods(exam.data, n, pag.forma);
      for (const p of periods) {
        if (p.start === period.start && p.end === period.end) {
          parcelasNoPeriodo++;
          const valParcela = (Number(pag.valor) || 0) / n;
          valorRecebidoNoPeriodo += valParcela;

          // Track payment method distribution (accent-insensitive)
          const formaNorm = String(pag.forma || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
          if (formaNorm.includes('credito') || formaNorm === 'cartao') {
            meiosDePagamento.credito.valor += valParcela;
            meiosDePagamento.credito.transacoes++;
          } else if (formaNorm.includes('debito')) {
            meiosDePagamento.debito.valor += valParcela;
            meiosDePagamento.debito.transacoes++;
          } else if (formaNorm.includes('pix')) {
            meiosDePagamento.pix.valor += valParcela;
            meiosDePagamento.pix.transacoes++;
          } else if (formaNorm.includes('dinheiro') || formaNorm.includes('especie')) {
            meiosDePagamento.dinheiro.valor += valParcela;
            meiosDePagamento.dinheiro.transacoes++;
          } else if (formaNorm.includes('transferencia') || formaNorm.includes('ted') || formaNorm.includes('doc')) {
            meiosDePagamento.transferencia.valor += valParcela;
            meiosDePagamento.transferencia.transacoes++;
          } else {
            meiosDePagamento.outros.valor += valParcela;
            meiosDePagamento.outros.transacoes++;
          }
        }
      }
    }

    if (parcelasNoPeriodo > 0) {
      // Deduções alocadas por cascata: o que entra à vista absorve primeiro; taxa de cartão
      // só nas parcelas do cartão; o excedente é dividido igualmente entre as parcelas.
      const alloc = getExamAllocationInPeriod(exam, period);
      faturamentoParticulares += valorRecebidoNoPeriodo;
      deducoesTaxasCartao += alloc.taxaCartao;
      deducoesImpostosNF += alloc.cats.nf;
      custosBiopsias += alloc.cats.biopsia;
      custosAcessorios += alloc.cats.acessorios;
      custosAnestesistas += alloc.cats.anestesista;
      honorariosParticulares += getHonorarioInPeriod(exam, period);
    }

    // Taxa de clínica: para fins de fluxo de caixa, entra integralmente no período do exame
    // (nos honorários ela é diluída nas parcelas — ver getExamParcelAllocations).
    if (isDateInPeriod(exam.data, period)) {
      receitaClinicaParticulares += Number(exam.taxaClinica) || 0;
    }
  });

  // 2. Exames de Convênio
  const conveniosRealizados = examesConvenio.filter((c) => isDateInPeriod(c.data, period));
  const conveniosFaturados = examesConvenio.filter((c) => {
    if (!c.fluxoLancado) return false;
    if (Array.isArray(c.fluxoRecebimentos) && c.fluxoRecebimentos.length > 0) {
      return getConvenioValorInPeriod(c, period) > 0;
    }
    return isDateInPeriod(c.fluxoData || c.data, period);
  });

  let faturamentoConvenios = 0;
  let honorariosConvenios = 0;
  let receitaClinicaConvenios = 0;

  conveniosFaturados.forEach((c) => {
    const hasMultiRecebimentos =
      Array.isArray(c.fluxoRecebimentos) && c.fluxoRecebimentos.length > 1;
    const valPeriodoRecebimento = hasMultiRecebimentos
      ? getConvenioValorInPeriod(c, period)
      : null;

    const valClinicaExplicit =
      c.valorClinica !== undefined && c.valorClinica !== null && c.valorClinica !== ''
        ? Number(c.valorClinica) || 0
        : null;
    const valMedicoExplicit = Number(c.valorMedico || 0);
    const valFaturado =
      valPeriodoRecebimento !== null
        ? valPeriodoRecebimento
        : Number(c.fluxoValorLancado) || ((valClinicaExplicit || 0) + valMedicoExplicit);
    const repasseTotal =
      c.valorRepasse !== undefined && Number(c.valorRepasse) >= 0
        ? Number(c.valorRepasse)
        : (Number(c.valorRepasseMedico1 || 0) + Number(c.valorRepasseMedico2 || 0));

    faturamentoConvenios += valFaturado;
    const isPrimaryPeriod = isDateInPeriod(c.fluxoData || c.data, period);
    if (!hasMultiRecebimentos || isPrimaryPeriod) {
      honorariosConvenios += repasseTotal;
    }
    // Se valorClinica foi definido explicitamente (ou fluxoValorLancado já representa a parte da clínica),
    // evita subtrair repasseTotal novamente do valor da clínica.
    const parteClinica =
      valPeriodoRecebimento !== null
        ? valPeriodoRecebimento
        : valClinicaExplicit !== null && valClinicaExplicit > 0
          ? valClinicaExplicit
          : Math.max(0, valFaturado - repasseTotal);
    receitaClinicaConvenios += parteClinica;
  });

  // 3. Outras Entradas do Fluxo de Caixa (não vinculadas a exames particulares ou convênios)
  const fluxoNoPeriodo = fluxoCaixa.filter((f) => isDateInPeriod(f.data, period));
  const entradasGerais = fluxoNoPeriodo.filter((f) => {
    if (f.tipo !== 'entrada') return false;
    // Exclude linked entries from exam split or convenios to prevent double counting
    if (f.detalheId || f.convenioId || f.isConvenioConsolidado || f.convenioConsolidado) return false;
    const nomeNorm = String(f.nome || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (
      nomeNorm.startsWith('TAXA DE CLINICA') ||
      nomeNorm.startsWith('REPASSE CONVENIO') ||
      nomeNorm.startsWith('BIOPSIA') ||
      nomeNorm.startsWith('VALOR DE ACESSORIOS') ||
      nomeNorm === 'UNIMED' ||
      nomeNorm === 'COOPEND'
    ) {
      return false;
    }
    return true;
  });

  const faturamentoOutrasEntradas = entradasGerais.reduce((s, f) => s + (Number(f.valor) || 0), 0);

  // 4. Receita Bruta Consolidada
  const faturamentoBrutoTotal = faturamentoParticulares + faturamentoConvenios + faturamentoOutrasEntradas;

  // 5. Total de Deduções da Receita & Custos Diretos
  const totalDeducoesReceita =
    deducoesTaxasCartao + deducoesImpostosNF + custosBiopsias + custosAcessorios + custosAnestesistas;

  // 6. Receita Operacional Líquida (após deduções fiscais e taxas de cartão)
  const receitaOperacionalLiquida = faturamentoBrutoTotal - totalDeducoesReceita;

  // 7. Despesas Operacionais (Saídas do Fluxo de Caixa)
  const categoriasDespesas = {
    'Folha de Pagamento / Pessoal': 0,
    'Material Médico / Insumos': 0,
    'Equipamentos / Manutenção': 0,
    'Aluguel / Condomínio': 0,
    'Contas (Água, Luz, Internet)': 0,
    'Impostos / Taxas': 0,
    'Serviços Terceirizados': 0,
    'Marketing / Administrativo': 0,
    'Outras Saídas': 0,
  };

  let totalDespesasOperacionais = 0;

  fluxoNoPeriodo.forEach((f) => {
    if (f.tipo === 'saida') {
      const valor = Number(f.valor) || 0;
      totalDespesasOperacionais += valor;
      const cat = f.categoria && categoriasDespesas[f.categoria] !== undefined ? f.categoria : 'Outras Saídas';
      categoriasDespesas[cat] += valor;
    }
  });

  // 8. Folha de Pagamento Resumo
  let totalFolhaLiquida = 0;
  let totalSalariosBase = 0;
  let totalBeneficios = 0;
  let totalVariaveis = 0;
  let totalDescontosFolha = 0;
  let colaboradoresCount = 0;

  folhaPagamento.forEach((emp) => {
    if (emp.ativo === false && !emp.periodos?.[period.start]) return;
    colaboradoresCount++;
    const pData = emp.periodos?.[period.start] || emp;
    const base = Number(pData.salarioBase || 0);
    const va = Number(pData.valeAlimentacao || 0);
    const vt = Number(pData.valeTransporte || 0);
    const ext = Number(pData.extras || 0);
    const prod = Number(pData.produtividade || 0);
    const desc = Number(pData.descontos || 0);
    const liq = base + va + vt + ext + prod - desc;

    totalSalariosBase += base;
    totalBeneficios += va + vt;
    totalVariaveis += ext + prod;
    totalDescontosFolha += desc;
    totalFolhaLiquida += liq;
  });

  // 9. Quadro de Médicos e Repasses (unificado via repasseCalculation)
  const {
    deficitClinica,
    cotaPorSocio: cotaDeficitPorSocio,
    rows: repasseRowsUnified,
  } = calculateAllDoctorsRepasseInPeriod(period, data);

  let totalHonorariosParticularesGeral = 0;
  let totalHonorariosConveniosGeral = 0;
  let totalHonorariosMedicosGeral = 0;
  let totalRepassesLiquidosGeral = 0;
  let totalAjustesCreditos = 0;
  let totalAjustesDebitos = 0;
  let totalCompensacoesConvenioGeral = 0;
  let totalAjustesLiquidosGeral = 0;
  let totalCotaDeficitGeral = 0;

  const repassesPorMedico = repasseRowsUnified.map((r) => {
    totalHonorariosParticularesGeral += r.honParticular;
    totalHonorariosConveniosGeral += r.honConvenio;
    totalHonorariosMedicosGeral += r.honTotal;
    totalRepassesLiquidosGeral += r.repasseLiquido;
    totalAjustesCreditos += r.creditos;
    totalAjustesDebitos += r.debitosComBnb;
    totalCompensacoesConvenioGeral += r.compensacaoConvenio;
    totalAjustesLiquidosGeral += r.ajustesLiquidos;
    totalCotaDeficitGeral += r.cotaDeficit;

    return {
      nome: r.nome,
      isSocio: r.isSocio,
      isAtivo: r.isAtivo,
      honParticular: r.honParticular,
      honorariosParticulares: r.honorariosParticulares,
      honConvenio: r.honConvenio,
      honorariosConvenio: r.honorariosConvenio,
      honTotal: r.honTotal,
      totalHonorariosBruto: r.totalHonorariosBruto,
      compensacaoConvenio: r.compensacaoConvenio,
      creditos: r.creditos,
      debitos: r.debitosComBnb,
      ajustesLiquidos: r.ajustesLiquidos,
      cotaDeficit: r.cotaDeficit,
      repasseLiquido: r.repasseLiquido,
      obs: r.obs,
    };
  });

  const honorariosParticularesUnificado =
    totalHonorariosParticularesGeral > 0 ? totalHonorariosParticularesGeral : honorariosParticulares;
  const honorariosConveniosUnificado =
    totalHonorariosConveniosGeral > 0 ? totalHonorariosConveniosGeral : honorariosConvenios;

  // Filter only doctors with movement or active doctors
  const repassesRelevantes = repassesPorMedico.filter(
    (m) => m.honTotal > 0 || m.creditos > 0 || m.debitos > 0 || m.compensacaoConvenio > 0 || m.cotaDeficit > 0 || m.isAtivo
  );

  // 10. Resultado Operacional Líquido da Clínica (DRE)
  // Usa repasses médicos ANTES da cota de déficit dos sócios para não inflar lucro operacional com aporte dos sócios
  const totalRepassesOperacionais = totalHonorariosMedicosGeral + totalAjustesLiquidosGeral;
  const resultadoLiquidoClinica =
    receitaOperacionalLiquida - totalRepassesOperacionais - totalDespesasOperacionais;
  const resultadoAposAporteSocios = resultadoLiquidoClinica + totalCotaDeficitGeral;

  const margemLiquidaPercent =
    faturamentoBrutoTotal > 0 ? (resultadoLiquidoClinica / faturamentoBrutoTotal) * 100 : 0;

  Object.keys(categoriasDespesas).forEach((k) => {
    categoriasDespesas[k] = roundCurrency(categoriasDespesas[k]);
  });
  Object.keys(meiosDePagamento).forEach((k) => {
    meiosDePagamento[k].valor = roundCurrency(meiosDePagamento[k].valor);
  });

  const folhaNaoLancadaNoCaixa =
    roundCurrency(totalFolhaLiquida) > 0 &&
    roundCurrency(categoriasDespesas['Folha de Pagamento / Pessoal'] || 0) === 0;

  return {
    period,
    // Faturamento
    faturamentoParticulares: roundCurrency(faturamentoParticulares),
    faturamentoConvenios: roundCurrency(faturamentoConvenios),
    faturamentoOutrasEntradas: roundCurrency(faturamentoOutrasEntradas),
    faturamentoBrutoTotal: roundCurrency(faturamentoBrutoTotal),
    // Volumes de atendimento
    totalExamesParticulares: examesParticularesRealizados.length,
    totalExamesConvenio: conveniosRealizados.length,
    totalConveniosFaturados: conveniosFaturados.length,
    totalAtendimentos: examesParticularesRealizados.length + conveniosRealizados.length,
    // Deduções
    deducoesTaxasCartao: roundCurrency(deducoesTaxasCartao),
    deducoesImpostosNF: roundCurrency(deducoesImpostosNF),
    custosBiopsias: roundCurrency(custosBiopsias),
    custosAcessorios: roundCurrency(custosAcessorios),
    custosAnestesistas: roundCurrency(custosAnestesistas),
    totalDeducoesReceita: roundCurrency(totalDeducoesReceita),
    // Receita Líquida
    receitaOperacionalLiquida: roundCurrency(receitaOperacionalLiquida),
    // Receita da clínica (taxa de clínica dos particulares: integral no período do exame;
    // convênios: parte da clínica no faturamento lançado)
    receitaClinicaParticulares: roundCurrency(receitaClinicaParticulares),
    receitaClinicaConvenios: roundCurrency(receitaClinicaConvenios),
    // Repasses Médicos
    honorariosParticulares: roundCurrency(honorariosParticularesUnificado),
    honorariosConvenios: roundCurrency(honorariosConveniosUnificado),
    totalHonorariosMedicos: roundCurrency(totalHonorariosMedicosGeral),
    totalRepassesLiquidos: roundCurrency(totalRepassesLiquidosGeral),
    totalAjustesCreditos: roundCurrency(totalAjustesCreditos),
    totalAjustesDebitos: roundCurrency(totalAjustesDebitos),
    totalCompensacoesConvenio: roundCurrency(totalCompensacoesConvenioGeral),
    totalAjustesLiquidos: roundCurrency(totalAjustesLiquidosGeral),
    totalCotaDeficit: roundCurrency(totalCotaDeficitGeral),
    repassesPorMedico: repassesRelevantes,
    // Despesas Operacionais
    totalDespesasOperacionais: roundCurrency(totalDespesasOperacionais),
    categoriasDespesas,
    // Folha de Pagamento
    folhaNaoLancadaNoCaixa,
    folhaResumo: {
      colaboradoresCount,
      totalSalariosBase: roundCurrency(totalSalariosBase),
      totalBeneficios: roundCurrency(totalBeneficios),
      totalVariaveis: roundCurrency(totalVariaveis),
      totalDescontosFolha: roundCurrency(totalDescontosFolha),
      totalFolhaLiquida: roundCurrency(totalFolhaLiquida),
      folhaNaoLancadaNoCaixa,
    },
    // Meios de Pagamento
    meiosDePagamento,
    // Resultado Líquido & Margens
    deficitClinica: roundCurrency(deficitClinica),
    cotaDeficitPorSocio: roundCurrency(cotaDeficitPorSocio),
    resultadoLiquidoClinica: roundCurrency(resultadoLiquidoClinica),
    resultadoAposAporteSocios: roundCurrency(resultadoAposAporteSocios),
    margemLiquidaPercent: Math.round(margemLiquidaPercent * 10) / 10,
    isSuperavit: resultadoLiquidoClinica >= 0,
  };
}

/**
 * Export consolidated financial statement to formatted CSV (Excel-compatible with BOM and semicolon delimiter)
 *
 * @param {object} report - Return value from getConsolidatedFinancialReport
 * @param {object} period - The acquisition period object { label, start, end }
 */
export function exportConsolidatedReportCSV(report, period) {
  if (!report || !period) return;
  const lines = [];
  const addLine = (row = []) =>
    lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(';'));
  const fmtPct = (part, total) => `${((part / (total || 1)) * 100).toFixed(1).replace('.', ',')}%`;

  // 1. Header
  addLine(['CLÍNICA ENDODIAGNOSE — RELATÓRIO FINANCEIRO CONSOLIDADO']);
  addLine(['Período de Competência', period.label, `De ${period.start} até ${period.end}`]);
  addLine(['Data de Extração', new Date().toLocaleDateString('pt-BR') + ' ' + new Date().toLocaleTimeString('pt-BR')]);
  addLine([]);

  // 2. Resumo Executivo
  addLine(['INDICADORES EXECUTIVOS (KPIS)']);
  addLine(['Indicador', 'Valor']);
  addLine(['Faturamento Bruto Consolidado', formatCurrency(report.faturamentoBrutoTotal)]);
  addLine(['Total de Custos Diretos & Deduções', formatCurrency(report.totalDeducoesReceita)]);
  addLine(['Total de Repasses Médicos Líquidos', formatCurrency(report.totalRepassesLiquidos)]);
  addLine(['Despesas Operacionais do Caixa', formatCurrency(report.totalDespesasOperacionais)]);
  addLine(['Resultado Líquido da Clínica', formatCurrency(report.resultadoLiquidoClinica)]);
  addLine(['Margem Líquida (%)', `${report.margemLiquidaPercent}%`]);
  addLine(['Status Operacional', report.isSuperavit ? 'SUPERÁVIT' : 'DÉFICIT']);
  addLine([]);

  // 3. Demonstrativo de Resultado (DRE Gerencial)
  addLine(['DEMONSTRATIVO DE RESULTADO DO EXERCÍCIO (DRE GERENCIAL)']);
  addLine(['Conta / Nível Operacional', 'Valor (R$)', '% Faturamento Bruto']);
  addLine(['1. RECEITA OPERACIONAL BRUTA', formatCurrency(report.faturamentoBrutoTotal), '100,0%']);
  addLine(['   1.1 Exames Particulares', formatCurrency(report.faturamentoParticulares), fmtPct(report.faturamentoParticulares, report.faturamentoBrutoTotal)]);
  addLine(['   1.2 Exames de Convênio', formatCurrency(report.faturamentoConvenios), fmtPct(report.faturamentoConvenios, report.faturamentoBrutoTotal)]);
  if (report.faturamentoOutrasEntradas > 0) {
    addLine(['   1.3 Outras Entradas do Caixa', formatCurrency(report.faturamentoOutrasEntradas), fmtPct(report.faturamentoOutrasEntradas, report.faturamentoBrutoTotal)]);
  }
  addLine(['2. DEDUÇÕES DA RECEITA E CUSTOS DIRETOS', `-${formatCurrency(report.totalDeducoesReceita)}`, fmtPct(report.totalDeducoesReceita, report.faturamentoBrutoTotal)]);
  addLine(['   2.1 Impostos & Notas Fiscais (Particulares)', `-${formatCurrency(report.deducoesImpostosNF)}`, fmtPct(report.deducoesImpostosNF, report.faturamentoBrutoTotal)]);
  addLine(['   2.2 Taxas de Cartão & Maquininhas', `-${formatCurrency(report.deducoesTaxasCartao)}`, fmtPct(report.deducoesTaxasCartao, report.faturamentoBrutoTotal)]);
  addLine(['   2.3 Custos Diretos com Biópsias', `-${formatCurrency(report.custosBiopsias)}`, fmtPct(report.custosBiopsias, report.faturamentoBrutoTotal)]);
  addLine(['   2.4 Custos com Acessórios', `-${formatCurrency(report.custosAcessorios)}`, fmtPct(report.custosAcessorios, report.faturamentoBrutoTotal)]);
  addLine(['   2.5 Honorários de Anestesistas', `-${formatCurrency(report.custosAnestesistas)}`, fmtPct(report.custosAnestesistas, report.faturamentoBrutoTotal)]);
  addLine(['3. RECEITA OPERACIONAL LÍQUIDA', formatCurrency(report.receitaOperacionalLiquida), fmtPct(report.receitaOperacionalLiquida, report.faturamentoBrutoTotal)]);
  addLine([
    '4. REPASSES & HONORÁRIOS MÉDICOS TOTAIS',
    report.totalRepassesLiquidos >= 0
      ? `-${formatCurrency(report.totalRepassesLiquidos)}`
      : `+${formatCurrency(Math.abs(report.totalRepassesLiquidos))}`,
    fmtPct(report.totalRepassesLiquidos, report.faturamentoBrutoTotal),
  ]);
  addLine(['   4.1 Honorários de Exames Particulares', `-${formatCurrency(report.honorariosParticulares)}`, fmtPct(report.honorariosParticulares, report.faturamentoBrutoTotal)]);
  addLine(['   4.2 Honorários de Exames de Convênios', `-${formatCurrency(report.honorariosConvenios)}`, fmtPct(report.honorariosConvenios, report.faturamentoBrutoTotal)]);
  if (
    report.totalAjustesDebitos > 0 ||
    report.totalAjustesCreditos > 0 ||
    report.totalCompensacoesConvenio > 0
  ) {
    addLine([
      '   4.3 Ajustes Líquidos de Repasses',
      formatCurrency(
        report.totalAjustesLiquidos ??
          report.totalAjustesCreditos - report.totalAjustesDebitos - (report.totalCompensacoesConvenio || 0)
      ),
      '',
    ]);
  }
  if (report.totalCotaDeficit > 0) {
    addLine(['   4.4 Rateio de Cota de Déficit (Sócios)', `+${formatCurrency(report.totalCotaDeficit)}`, '']);
  }
  addLine(['5. DESPESAS OPERACIONAIS DO CAIXA', `-${formatCurrency(report.totalDespesasOperacionais)}`, fmtPct(report.totalDespesasOperacionais, report.faturamentoBrutoTotal)]);
  Object.entries(report.categoriasDespesas || {}).forEach(([cat, val]) => {
    if (val > 0) {
      addLine([`   5.x ${cat}`, `-${formatCurrency(val)}`, fmtPct(val, report.faturamentoBrutoTotal)]);
    }
  });
  addLine(['6. RESULTADO OPERACIONAL LÍQUIDO DA CLÍNICA', formatCurrency(report.resultadoLiquidoClinica), `${String(report.margemLiquidaPercent).replace('.', ',')}%`]);
  if (report.totalCotaDeficit > 0) {
    addLine(['7. RESULTADO APÓS APORTE DOS SÓCIOS (COTA DÉFICIT)', formatCurrency(report.resultadoAposAporteSocios), '']);
  }
  addLine([]);

  // 4. Repasses por Médico
  addLine(['QUADRO DE REPASSES POR PROFISSIONAL']);
  addLine(['Médico', 'Vínculo', 'Particulares (R$)', 'Convênios (R$)', 'Total Bruto (R$)', 'Ajustes Líquidos (R$)', 'Cota Déficit (R$)', 'Repasse Líquido (R$)']);
  (report.repassesPorMedico || []).forEach((r) => {
    addLine([
      r.nome,
      r.isSocio ? 'Sócio' : 'Prestador',
      formatCurrency(r.honorariosParticulares),
      formatCurrency(r.honorariosConvenio),
      formatCurrency(r.totalHonorariosBruto),
      formatCurrency(r.ajustesLiquidos),
      r.cotaDeficit > 0 ? `-${formatCurrency(r.cotaDeficit)}` : 'R$ 0,00',
      formatCurrency(r.repasseLiquido),
    ]);
  });
  addLine([]);

  // 5. Meios de Pagamento
  addLine(['DISTRIBUIÇÃO POR MEIO DE PAGAMENTO (PARTICULARES)']);
  addLine(['Meio de Pagamento', 'Transações', 'Valor Recebido (R$)', 'Participação (%)']);
  const totalMeios = Object.values(report.meiosDePagamento || {}).reduce((s, m) => s + m.valor, 0) || 1;
  Object.values(report.meiosDePagamento || {}).forEach((m) => {
    if (m.valor > 0 || m.transacoes > 0) {
      addLine([m.label, m.transacoes, formatCurrency(m.valor), `${((m.valor / totalMeios) * 100).toFixed(1)}%`]);
    }
  });
  addLine([]);

  // 6. Folha de Pagamento
  addLine(['RESUMO DA FOLHA DE PAGAMENTO (COMPETÊNCIA)']);
  addLine(['Colaboradores Cadastrados', report.folhaResumo.colaboradoresCount]);
  addLine(['Salários Base Totais', formatCurrency(report.folhaResumo.totalSalariosBase)]);
  addLine(['Benefícios Totais (VT, VR, etc.)', formatCurrency(report.folhaResumo.totalBeneficios)]);
  addLine(['Valores Variáveis / Adicionais', formatCurrency(report.folhaResumo.totalVariaveis)]);
  addLine(['Descontos em Folha', `-${formatCurrency(report.folhaResumo.totalDescontosFolha)}`]);
  addLine(['Total Líquido da Folha', formatCurrency(report.folhaResumo.totalFolhaLiquida)]);

  const BOM = '\uFEFF';
  const csvContent = BOM + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `relatorio_consolidado_${period.start}_${period.end}.csv`);
}

