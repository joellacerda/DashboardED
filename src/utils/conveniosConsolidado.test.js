import { describe, it, expect, beforeEach } from 'vitest';
import {
  normalizeConvenioName,
  getConvenioFluxoDestino,
  getConvenioFluxoRecebimentos,
  getConvenioValorInPeriod,
  syncConveniosFluxoConsolidado,
  syncConvenioToDetalhes,
  setData,
  MODULES,
} from './storage';
import { getConsolidatedFinancialReport } from './relatorioConsolidado';
import { getAcquisitionPeriod, getDoctorCompensacaoInPeriod, DEFAULT_EXAMES } from './helpers';
import { getDoctorPeriodMetrics } from './medicoAnalytics';

// Simple in-memory localStorage shim if needed
const storageMock = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, value) => {
      store[key] = String(value);
    },
    removeItem: (key) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = storageMock;
}

describe('getConvenioFluxoDestino', () => {
  it('direciona Unimed e suas variações para a entrada consolidada "UNIMED"', () => {
    expect(getConvenioFluxoDestino('UNIMED')).toEqual({
      key: 'UNIMED',
      display: 'UNIMED',
      isUnimed: true,
      isCoopend: false,
      convenioOrigem: 'UNIMED',
    });
    expect(getConvenioFluxoDestino('Unimed')).toEqual({
      key: 'UNIMED',
      display: 'UNIMED',
      isUnimed: true,
      isCoopend: false,
      convenioOrigem: 'Unimed',
    });
    expect(getConvenioFluxoDestino('UNIMED FORTALEZA')).toEqual({
      key: 'UNIMED',
      display: 'UNIMED',
      isUnimed: true,
      isCoopend: false,
      convenioOrigem: 'UNIMED FORTALEZA',
    });
  });

  it('direciona qualquer convênio que não seja Unimed (como IPM, Bradesco, Cassi) para "COOPEND"', () => {
    // IPM
    const ipm = getConvenioFluxoDestino('IPM');
    expect(ipm.key).toBe('COOPEND');
    expect(ipm.display).toBe('COOPEND');
    expect(ipm.isUnimed).toBe(false);

    // Bradesco
    const bradesco = getConvenioFluxoDestino('Bradesco');
    expect(bradesco.key).toBe('COOPEND');
    expect(bradesco.display).toBe('COOPEND');
    expect(bradesco.isUnimed).toBe(false);

    // Cassi
    const cassi = getConvenioFluxoDestino('CASSI');
    expect(cassi.key).toBe('COOPEND');
    expect(cassi.display).toBe('COOPEND');
    expect(cassi.isUnimed).toBe(false);

    // Coopend
    const coopend = getConvenioFluxoDestino('Coopend');
    expect(coopend.key).toBe('COOPEND');
    expect(coopend.display).toBe('COOPEND');
    expect(coopend.isUnimed).toBe(false);

    // Vazio/nulo
    expect(getConvenioFluxoDestino('')).toEqual({
      key: 'COOPEND',
      display: 'COOPEND',
      isUnimed: false,
      isCoopend: true,
    });
    expect(getConvenioFluxoDestino(null)).toEqual({
      key: 'COOPEND',
      display: 'COOPEND',
      isUnimed: false,
      isCoopend: true,
    });
  });
});

describe('normalizeConvenioName', () => {
  it('normaliza variações de UNIMED para chave UNIMED e display UNIMED', () => {
    expect(normalizeConvenioName('UNIMED')).toEqual({ key: 'UNIMED', display: 'UNIMED' });
    expect(normalizeConvenioName('Unimed')).toEqual({ key: 'UNIMED', display: 'UNIMED' });
    expect(normalizeConvenioName('unimed')).toEqual({ key: 'UNIMED', display: 'UNIMED' });
    expect(normalizeConvenioName('UNIMED FORTALEZA')).toEqual({ key: 'UNIMED', display: 'UNIMED' });
  });

  it('normaliza variações de COOPEND para chave COOPEND e display COOPEND', () => {
    expect(normalizeConvenioName('COOPEND')).toEqual({ key: 'COOPEND', display: 'COOPEND' });
    expect(normalizeConvenioName('Coopend')).toEqual({ key: 'COOPEND', display: 'COOPEND' });
    expect(normalizeConvenioName('coopend')).toEqual({ key: 'COOPEND', display: 'COOPEND' });
  });

  it('mantém outros convênios com formatação adequada', () => {
    expect(normalizeConvenioName('BRADESCO')).toEqual({ key: 'BRADESCO', display: 'BRADESCO' });
    expect(normalizeConvenioName('Amil')).toEqual({ key: 'AMIL', display: 'AMIL' });
  });

  it('trata valores nulos ou vazios', () => {
    expect(normalizeConvenioName('')).toEqual({ key: '', display: '' });
    expect(normalizeConvenioName(null)).toEqual({ key: '', display: '' });
  });
});

describe('syncConveniosFluxoConsolidado', () => {
  beforeEach(() => {
    setData(MODULES.examesConvenio, []);
    setData(MODULES.fluxoCaixa, []);
  });

  it('cria uma única entrada de "UNIMED" no fluxo para o primeiro exame lançado', () => {
    const exame1 = {
      id: 'ex_1',
      convenio: 'UNIMED',
      paciente: 'JOAO SILVA',
      data: '2026-10-05',
      fluxoLancado: true,
      fluxoValorLancado: 300,
      fluxoData: '2026-10-05',
    };
    setData(MODULES.examesConvenio, [exame1]);

    const fluxo = syncConveniosFluxoConsolidado();
    const unimedEntries = fluxo.filter((f) => f.nome === 'UNIMED');

    expect(unimedEntries.length).toBe(1);
    expect(unimedEntries[0].valor).toBe(300);
    expect(unimedEntries[0].isConvenioConsolidado).toBe(true);
    expect(unimedEntries[0].qtdExames).toBe(1);
    expect(unimedEntries[0].examesIds).toEqual(['ex_1']);
  });

  it('incrementa o valor da entrada única de "UNIMED" ao adicionar novos exames', () => {
    const exame1 = {
      id: 'ex_1',
      convenio: 'UNIMED',
      paciente: 'JOAO SILVA',
      data: '2026-10-05',
      fluxoLancado: true,
      fluxoValorLancado: 300,
      fluxoData: '2026-10-05',
    };
    const exame2 = {
      id: 'ex_2',
      convenio: 'UNIMED',
      paciente: 'MARIA SANTOS',
      data: '2026-10-08',
      fluxoLancado: true,
      fluxoValorLancado: 450,
      fluxoData: '2026-10-08',
    };
    const exame3 = {
      id: 'ex_3',
      convenio: 'UNIMED',
      paciente: 'CARLOS LIMA',
      data: '2026-10-10',
      fluxoLancado: true,
      fluxoValorLancado: 250,
      fluxoData: '2026-10-10',
    };

    setData(MODULES.examesConvenio, [exame1, exame2, exame3]);

    const fluxo = syncConveniosFluxoConsolidado();
    const unimedEntries = fluxo.filter((f) => f.nome === 'UNIMED');

    // Continua sendo APENAS UMA entrada consolidada
    expect(unimedEntries.length).toBe(1);
    // Valor total incrementado: 300 + 450 + 250 = 1000
    expect(unimedEntries[0].valor).toBe(1000);
    expect(unimedEntries[0].qtdExames).toBe(3);
    expect(unimedEntries[0].data).toBe('2026-10-10'); // Data do recebimento mais recente
    expect(unimedEntries[0].examesIds).toEqual(['ex_1', 'ex_2', 'ex_3']);
  });

  it('mantém entradas separadas e únicas para "UNIMED" e "COOPEND"', () => {
    const exameUnimed1 = {
      id: 'u_1',
      convenio: 'UNIMED',
      data: '2026-10-05',
      fluxoLancado: true,
      fluxoValorLancado: 300,
      fluxoData: '2026-10-05',
    };
    const exameUnimed2 = {
      id: 'u_2',
      convenio: 'UNIMED',
      data: '2026-10-06',
      fluxoLancado: true,
      fluxoValorLancado: 200,
      fluxoData: '2026-10-06',
    };
    const exameCoopend1 = {
      id: 'c_1',
      convenio: 'COOPEND',
      data: '2026-10-07',
      fluxoLancado: true,
      fluxoValorLancado: 500,
      fluxoData: '2026-10-07',
    };
    const exameCoopend2 = {
      id: 'c_2',
      convenio: 'COOPEND',
      data: '2026-10-09',
      fluxoLancado: true,
      fluxoValorLancado: 350,
      fluxoData: '2026-10-09',
    };

    setData(MODULES.examesConvenio, [exameUnimed1, exameUnimed2, exameCoopend1, exameCoopend2]);

    const fluxo = syncConveniosFluxoConsolidado();
    const unimedEntries = fluxo.filter((f) => f.nome === 'UNIMED');
    const coopendEntries = fluxo.filter((f) => f.nome === 'COOPEND');

    expect(unimedEntries.length).toBe(1);
    expect(unimedEntries[0].valor).toBe(500); // 300 + 200

    expect(coopendEntries.length).toBe(1);
    expect(coopendEntries[0].valor).toBe(850); // 500 + 350

    // No total de convênios há exatamente 2 lançamentos no caixa
    expect(fluxo.length).toBe(2);
  });

  it('consolida exames de IPM, Bradesco e outros convênios não-Unimed na entrada única de "COOPEND"', () => {
    // Exame pelo IPM
    const exameIPM = {
      id: 'ex_ipm',
      convenio: 'IPM',
      paciente: 'MARIA ALVES',
      data: '2026-10-04',
      fluxoLancado: true,
      fluxoValorLancado: 350,
      fluxoData: '2026-10-04',
    };
    // Exame pelo Bradesco
    const exameBradesco = {
      id: 'ex_brad',
      convenio: 'BRADESCO SAUDE',
      paciente: 'FERNANDO DIAS',
      data: '2026-10-06',
      fluxoLancado: true,
      fluxoValorLancado: 450,
      fluxoData: '2026-10-06',
    };
    // Exame pela Cassi
    const exameCassi = {
      id: 'ex_cassi',
      convenio: 'CASSI',
      paciente: 'ANA PAULA',
      data: '2026-10-08',
      fluxoLancado: true,
      fluxoValorLancado: 200,
      fluxoData: '2026-10-08',
    };
    // Exame pela Unimed
    const exameUnimed = {
      id: 'ex_uni',
      convenio: 'UNIMED',
      paciente: 'ROBERTO COSTA',
      data: '2026-10-07',
      fluxoLancado: true,
      fluxoValorLancado: 600,
      fluxoData: '2026-10-07',
    };

    setData(MODULES.examesConvenio, [exameIPM, exameBradesco, exameCassi, exameUnimed]);

    const fluxo = syncConveniosFluxoConsolidado();

    // No fluxo de caixa só devem existir DUAS entradas de convênio: "UNIMED" e "COOPEND"
    expect(fluxo.length).toBe(2);

    const unimed = fluxo.find((f) => f.nome === 'UNIMED');
    const coopend = fluxo.find((f) => f.nome === 'COOPEND');

    expect(unimed).toBeDefined();
    expect(unimed.valor).toBe(600);
    expect(unimed.qtdExames).toBe(1);

    expect(coopend).toBeDefined();
    // IPM (350) + Bradesco (450) + Cassi (200) = 1000
    expect(coopend.valor).toBe(1000);
    expect(coopend.qtdExames).toBe(3);
    expect(coopend.isConvenioConsolidado).toBe(true);
    expect(coopend.convenioConsolidado).toBe('COOPEND');
    expect(coopend.examesIds).toEqual(['ex_ipm', 'ex_brad', 'ex_cassi']);

    // Nenhuma entrada individual com nome IPM, Bradesco ou Cassi existe no fluxo
    expect(fluxo.find((f) => f.nome === 'IPM')).toBeUndefined();
    expect(fluxo.find((f) => f.nome === 'BRADESCO SAUDE')).toBeUndefined();
    expect(fluxo.find((f) => f.nome === 'CASSI')).toBeUndefined();
  });

  it('atualiza o valor consolidado ao alterar ou remover um exame', () => {
    const exame1 = {
      id: 'ex_1',
      convenio: 'UNIMED',
      data: '2026-10-05',
      fluxoLancado: true,
      fluxoValorLancado: 300,
      fluxoData: '2026-10-05',
    };
    const exame2 = {
      id: 'ex_2',
      convenio: 'UNIMED',
      data: '2026-10-08',
      fluxoLancado: true,
      fluxoValorLancado: 450,
      fluxoData: '2026-10-08',
    };

    setData(MODULES.examesConvenio, [exame1, exame2]);
    let fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.find((f) => f.nome === 'UNIMED').valor).toBe(750);

    // Atualiza exame 2 para R$ 550
    const exame2Atualizado = { ...exame2, fluxoValorLancado: 550 };
    setData(MODULES.examesConvenio, [exame1, exame2Atualizado]);
    fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.find((f) => f.nome === 'UNIMED').valor).toBe(850);

    // Remove exame 2 (deixando apenas exame 1)
    setData(MODULES.examesConvenio, [exame1]);
    fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.find((f) => f.nome === 'UNIMED').valor).toBe(300);

    // Remove todos os exames de Unimed
    setData(MODULES.examesConvenio, []);
    fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.filter((f) => f.nome === 'UNIMED').length).toBe(0);
  });

  it('limpa entradas antigas fragmentadas de "REPASSE CONVÊNIO..." e consolida', () => {
    // Entradas legadas fragmentadas no fluxo
    const legacyFluxo = [
      { id: 'f_old_1', nome: 'REPASSE CONVÊNIO UNIMED — JOAO', valor: 300, convenioId: 'ex_1', data: '2026-10-05' },
      { id: 'f_old_2', nome: 'REPASSE CONVÊNIO UNIMED — MARIA', valor: 400, convenioId: 'ex_2', data: '2026-10-06' },
      { id: 'f_normal', nome: 'PAGAMENTO DIVERSO', valor: 150, tipo: 'entrada', data: '2026-10-05' },
    ];
    setData(MODULES.fluxoCaixa, legacyFluxo);

    const exame1 = { id: 'ex_1', convenio: 'UNIMED', data: '2026-10-05', fluxoLancado: true, fluxoValorLancado: 300 };
    const exame2 = { id: 'ex_2', convenio: 'UNIMED', data: '2026-10-06', fluxoLancado: true, fluxoValorLancado: 400 };
    setData(MODULES.examesConvenio, [exame1, exame2]);

    const fluxo = syncConveniosFluxoConsolidado();

    // Entradas antigas com REPASSE CONVÊNIO ou convenioId foram removidas
    expect(fluxo.find((f) => f.id === 'f_old_1')).toBeUndefined();
    expect(fluxo.find((f) => f.id === 'f_old_2')).toBeUndefined();
    // Entrada não relacionada foi preservada
    expect(fluxo.find((f) => f.id === 'f_normal')).toBeDefined();
    // Entrada única consolidada "UNIMED" presente com a soma total
    const unimed = fluxo.find((f) => f.nome === 'UNIMED');
    expect(unimed).toBeDefined();
    expect(unimed.valor).toBe(700);
  });
});

describe('relatório consolidado com entradas Unimed e Coopend', () => {
  it('não duplica faturamento quando Unimed e Coopend estão consolidados no fluxo', () => {
    const period = getAcquisitionPeriod(new Date('2026-10-01T00:00:00'));

    const examesConvenio = [
      {
        id: 'u1',
        convenio: 'UNIMED',
        data: '2026-10-05',
        fluxoLancado: true,
        fluxoValorLancado: 500,
        fluxoData: '2026-10-05',
        valorClinica: 500,
        valorMedico: 0,
      },
      {
        id: 'c1',
        convenio: 'COOPEND',
        data: '2026-10-08',
        fluxoLancado: true,
        fluxoValorLancado: 800,
        fluxoData: '2026-10-08',
        valorClinica: 800,
        valorMedico: 0,
      },
    ];

    const fluxoCaixa = [
      {
        id: 'conv_cons_unimed_20260916',
        nome: 'UNIMED',
        tipo: 'entrada',
        valor: 500,
        data: '2026-10-05',
        isConvenioConsolidado: true,
        convenioConsolidado: 'UNIMED',
      },
      {
        id: 'conv_cons_coopend_20260916',
        nome: 'COOPEND',
        tipo: 'entrada',
        valor: 800,
        data: '2026-10-08',
        isConvenioConsolidado: true,
        convenioConsolidado: 'COOPEND',
      },
      {
        id: 'outra_entrada',
        nome: 'CONSULTORIA',
        tipo: 'entrada',
        valor: 200,
        data: '2026-10-02',
      },
    ];

    const report = getConsolidatedFinancialReport(
      { examesConvenio, fluxoCaixa, detalhesExames: [] },
      period
    );

    // Faturamento de convênios = 500 + 800 = 1300
    expect(report.faturamentoConvenios).toBe(1300);
    // Outras entradas do fluxo = apenas 200 (Unimed e Coopend não são contados em duplicidade)
    expect(report.faturamentoOutrasEntradas).toBe(200);
    // Total bruto = 1300 + 200 = 1500
    expect(report.faturamentoBrutoTotal).toBe(1500);
  });
});

describe('partilha de endoscopia com polipectomia e acessório/alça', () => {
  beforeEach(() => {
    setData(MODULES.examesConvenio, []);
    setData(MODULES.detalhesExames, []);
    setData(MODULES.fluxoCaixa, []);
  });

  it('calcula e sincroniza a partilha correta de polipectomia (50/50) e alça descartável (100% clínica)', () => {
    // Cenário descrito pelo usuário:
    // Convênio paga taxa de sala (R$ 150) para a clínica
    // Convênio repassa honorários (R$ 200) + polipectomia (R$ 300) + alça (R$ 250) ao médico
    const taxaSala = 150;
    const honorarios = 200;
    const polipectomia = 300;
    const alca = 250;

    const direitoClinica = taxaSala + (polipectomia * 0.5) + alca; // 150 + 150 + 250 = 550
    const direitoMedico = honorarios + (polipectomia * 0.5); // 200 + 150 = 350
    const recebidoMedico = honorarios + polipectomia + alca; // 750
    const compensacaoClinica = recebidoMedico - direitoMedico; // 400

    expect(direitoClinica).toBe(550);
    expect(direitoMedico).toBe(350);
    expect(compensacaoClinica).toBe(400);

    const exame = {
      id: 'ex_polip_1',
      convenio: 'IPM',
      paciente: 'SEBASTIAO GOMES',
      medico: 'DR. JOEL',
      exame: 'ENDOSCOPIA DIGESTIVA ALTA',
      procedimentoComplementar: 'POLIPECTOMIA',
      data: '2026-10-09',
      modoPartilha: 'polipectomia',
      valorTaxaSala: taxaSala,
      valorHonorariosBase: honorarios,
      valorPolipectomia: polipectomia,
      valorAcessorio: alca,
      valorClinica: taxaSala,
      valorMedico: recebidoMedico,
      direitoClinica,
      direitoMedico,
      valorCompensacaoClinica: compensacaoClinica,
      fluxoLancado: true,
      fluxoValorLancado: direitoClinica, // R$ 550 consolidado no caixa
      fluxoData: '2026-10-09',
    };

    setData(MODULES.examesConvenio, [exame]);

    // 1. Sincroniza com detalhesExames
    const detalhe = syncConvenioToDetalhes(exame);
    expect(detalhe).toBeDefined();
    expect(detalhe.taxaClinica).toBe(550);
    expect(detalhe.valorAcessorios).toBe(250);
    expect(detalhe.acessorioParaMedico).toBe(false);

    // 2. Sincroniza com Fluxo de Caixa
    const fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.length).toBe(1);
    expect(fluxo[0].nome).toBe('COOPEND'); // IPM roteia para COOPEND
    expect(fluxo[0].valor).toBe(550);

    // 3. Verifica apuração de compensações no período aquisitivo:
    // Mesmo que o exame tenha sido realizado pelo DR. JOEL, a compensação entra apenas para o DR. OLIVEIRA
    const period = getAcquisitionPeriod(new Date(2026, 9, 9)); // Outubro/2026
    const compInfoJoel = getDoctorCompensacaoInPeriod('DR. JOEL', period, [exame]);
    expect(compInfoJoel.total).toBe(0);
    expect(compInfoJoel.count).toBe(0);

    const compInfoOliveira = getDoctorCompensacaoInPeriod('DR. OLIVEIRA', period, [exame]);
    expect(compInfoOliveira.total).toBe(400);
    expect(compInfoOliveira.count).toBe(1);
    expect(compInfoOliveira.items[0].valorCompensacao).toBe(400);
    expect(compInfoOliveira.items[0].valorAcessorio).toBe(250);
    expect(compInfoOliveira.items[0].medico).toBe('DR. JOEL');

    // 4. Verifica dedução automática no relatório financeiro consolidado
      const exameParticularOliveira = {
        id: 'ex_part_1',
        data: '2026-10-09',
        paciente: 'MARIA SILVA',
        medico: 'DR. OLIVEIRA',
        honorariosMedicos: 1000,
        valorTotal: 1500,
        taxaClinica: 500,
        formaPagamento: 'PIX',
        pagamentos: [{ forma: 'PIX', valor: 1500, parcelas: 1 }],
        isConvenio: false,
      };

      const reportData = {
        examesConvenio: [exame],
        detalhesExames: [detalhe, exameParticularOliveira],
        fluxoCaixa: fluxo,
        medicos: [
          { nome: 'DR. JOEL', socio: false, ativo: true },
          { nome: 'DR. OLIVEIRA', socio: true, ativo: true },
        ],
        repassesAjustes: [],
      };

      const relatorio = getConsolidatedFinancialReport(reportData, period);
  const repasseJoel = relatorio.repassesPorMedico.find((m) => m.nome === 'DR. JOEL');
  expect(repasseJoel).toBeDefined();
  expect(repasseJoel.compensacaoConvenio).toBe(0);

  const repasseOliveira = relatorio.repassesPorMedico.find((m) => m.nome === 'DR. OLIVEIRA');
  expect(repasseOliveira).toBeDefined();
  expect(repasseOliveira.honParticular).toBe(1000);
  expect(repasseOliveira.compensacaoConvenio).toBe(400);
  expect(repasseOliveira.repasseLiquido).toBe(600); // 1000 - 400 = 600

  // 5. Verifica dedução nas métricas analíticas individuais do DR. OLIVEIRA
  const medicoMetrics = getDoctorPeriodMetrics('DR. OLIVEIRA', period, reportData);
  expect(medicoMetrics.compensacaoConvenios).toBe(400);
  expect(medicoMetrics.repasseLiquido).toBe(600);
});
});

describe('detalhamento de exames por tag de pagamento consolidado', () => {
  beforeEach(() => {
    setData(MODULES.examesConvenio, []);
    setData(MODULES.fluxoCaixa, []);
  });

  it('permite resgatar e listar todos os exames inseridos em um lote de pagamento consolidado no fluxo de caixa', () => {
    const examCamed = {
      id: 'ex_camed_1',
      convenio: 'CAMED',
      paciente: 'MARIA APARECIDA',
      medico: 'DR. JOEL',
      exame: 'COLONOSCOPIA',
      data: '2026-10-10',
      fluxoLancado: true,
      fluxoValorLancado: 380,
      valorClinica: 380,
    };
    const examIpm = {
      id: 'ex_ipm_1',
      convenio: 'IPM',
      paciente: 'JOSE CARLOS',
      medico: 'DRA. MARINA',
      exame: 'ENDOSCOPIA',
      data: '2026-10-11',
      fluxoLancado: true,
      fluxoValorLancado: 220,
      valorClinica: 220,
    };
    const examUnimed = {
      id: 'ex_uni_1',
      convenio: 'UNIMED',
      paciente: 'ANA BEATRIZ',
      medico: 'DR. JOEL',
      exame: 'ENDOSCOPIA',
      data: '2026-10-12',
      fluxoLancado: true,
      fluxoValorLancado: 400,
      valorClinica: 400,
    };

    const exames = [examCamed, examIpm, examUnimed];
    setData(MODULES.examesConvenio, exames);

    const fluxo = syncConveniosFluxoConsolidado();
    const coopendEntry = fluxo.find((f) => f.nome === 'COOPEND');
    const unimedEntry = fluxo.find((f) => f.nome === 'UNIMED');

    expect(coopendEntry).toBeDefined();
    expect(coopendEntry.qtdExames).toBe(2);
    expect(coopendEntry.valor).toBe(600); // 380 + 220
    expect(coopendEntry.examesIds).toEqual(['ex_camed_1', 'ex_ipm_1']);

    expect(unimedEntry).toBeDefined();
    expect(unimedEntry.qtdExames).toBe(1);
    expect(unimedEntry.valor).toBe(400);
    expect(unimedEntry.examesIds).toEqual(['ex_uni_1']);

    // Simulação do clique na tag do lote COOPEND:
    const examesCoopend = exames.filter((e) => coopendEntry.examesIds.includes(e.id));
    expect(examesCoopend.length).toBe(2);
    expect(examesCoopend.map((e) => e.convenio)).toEqual(['CAMED', 'IPM']);
    const somaClinica = examesCoopend.reduce((s, e) => s + (e.fluxoValorLancado || e.valorClinica), 0);
    expect(somaClinica).toBe(coopendEntry.valor);

    // Simulação do clique na tag do lote UNIMED:
    const examesUnimed = exames.filter((e) => unimedEntry.examesIds.includes(e.id));
    expect(examesUnimed.length).toBe(1);
    expect(examesUnimed[0].convenio).toBe('UNIMED');
    expect(examesUnimed[0].paciente).toBe('ANA BEATRIZ');
  });

  it('separa ("zera") o acumulado de COOPEND mês a mês por período aquisitivo', () => {
    const exameOutNov = {
      id: 'ex_coopend_out',
      convenio: 'ABERTTA SAUDE',
      paciente: 'PACIENTE OUTUBRO',
      data: '2026-11-15',
      fluxoLancado: true,
      fluxoValorLancado: 406.18,
      fluxoData: '2026-11-15',
    };
    const exameNovDez = {
      id: 'ex_coopend_nov',
      convenio: 'ABERTTA SAUDE',
      paciente: 'PACIENTE NOVEMBRO',
      data: '2026-11-16',
      fluxoLancado: true,
      fluxoValorLancado: 250.0,
      fluxoData: '2026-11-16',
    };

    setData(MODULES.examesConvenio, [exameOutNov, exameNovDez]);
    const fluxo = syncConveniosFluxoConsolidado();

    const coopendOutNov = fluxo.find(
      (f) => f.convenioConsolidado === 'COOPEND' && f.periodoStart === '2026-10-16'
    );
    const coopendNovDez = fluxo.find(
      (f) => f.convenioConsolidado === 'COOPEND' && f.periodoStart === '2026-11-16'
    );

    expect(coopendOutNov).toBeDefined();
    expect(coopendOutNov.valor).toBe(406.18);

    expect(coopendNovDez).toBeDefined();
    expect(coopendNovDez.valor).toBe(250.0);
  });

  it('inclui RETOSSIGMOIDOSCOPIA e COLOCAÇÃO DE BALÃO na lista padrão de exames realizáveis', () => {
    expect(DEFAULT_EXAMES).toContain('RETOSSIGMOIDOSCOPIA');
    expect(DEFAULT_EXAMES).toContain('COLOCAÇÃO DE BALÃO');
  });

  it('consolida exame pago em múltiplas datas/competências separadamente no Fluxo de Caixa (ex: parte em novembro e parte em dezembro)', () => {
    const exameDividido = {
      id: 'ex_cassi_split',
      convenio: 'CASSI',
      paciente: 'PACIENTE PARCIAL',
      medico: 'DR. JOEL',
      exame: 'COLONOSCOPIA',
      data: '2026-10-20',
      valorClinica: 773.04,
      fluxoLancado: true,
      fluxoValorLancado: 773.04,
      fluxoData: '2026-11-15',
      fluxoRecebimentos: [
        {
          id: 'rec_1',
          data: '2026-11-15',
          valor: 400.0,
          periodoStart: '2026-10-16',
          periodoEnd: '2026-11-15',
          periodoLabel: '16/Out/2026 — 15/Nov/2026',
        },
        {
          id: 'rec_2',
          data: '2026-12-10',
          valor: 373.04,
          periodoStart: '2026-11-16',
          periodoEnd: '2026-12-15',
          periodoLabel: '16/Nov/2026 — 15/Dez/2026',
        },
      ],
    };

    setData(MODULES.examesConvenio, [exameDividido]);
    const fluxo = syncConveniosFluxoConsolidado();

    const coopendNov = fluxo.find(
      (f) => f.convenioConsolidado === 'COOPEND' && f.periodoStart === '2026-10-16'
    );
    const coopendDez = fluxo.find(
      (f) => f.convenioConsolidado === 'COOPEND' && f.periodoStart === '2026-11-16'
    );

    expect(coopendNov).toBeDefined();
    expect(coopendNov.valor).toBe(400.0);
    expect(coopendNov.examesIds).toEqual(['ex_cassi_split']);
    expect(coopendNov.qtdExames).toBe(1);

    expect(coopendDez).toBeDefined();
    expect(coopendDez.valor).toBe(373.04);
    expect(coopendDez.examesIds).toEqual(['ex_cassi_split']);
    expect(coopendDez.qtdExames).toBe(1);

    // Helpers de consulta por período retornam apenas a parcela de cada competência
    expect(
      getConvenioValorInPeriod(exameDividido, { start: '2026-10-16', end: '2026-11-15' })
    ).toBe(400.0);
    expect(
      getConvenioValorInPeriod(exameDividido, { start: '2026-11-16', end: '2026-12-15' })
    ).toBe(373.04);
    expect(getConvenioFluxoRecebimentos(exameDividido)).toHaveLength(2);

    // Relatório consolidado reflete apenas a parcela de cada competência
    const relNov = getConsolidatedFinancialReport(
      { examesConvenio: [exameDividido], fluxoCaixa: fluxo },
      { start: '2026-10-16', end: '2026-11-15', label: '16/Out/2026 — 15/Nov/2026' }
    );
    const relDez = getConsolidatedFinancialReport(
      { examesConvenio: [exameDividido], fluxoCaixa: fluxo },
      { start: '2026-11-16', end: '2026-12-15', label: '16/Nov/2026 — 15/Dez/2026' }
    );
    expect(relNov.faturamentoConvenios).toBe(400.0);
    expect(relDez.faturamentoConvenios).toBe(373.04);
  });

  it('soma múltiplos recebimentos do mesmo exame dentro da mesma competência sem duplicar o ID do exame', () => {
    const exameMesmaComp = {
      id: 'ex_unimed_dup',
      convenio: 'UNIMED',
      paciente: 'PACIENTE MESMA COMP',
      data: '2026-10-20',
      fluxoLancado: true,
      fluxoValorLancado: 500.0,
      fluxoData: '2026-10-25',
      fluxoRecebimentos: [
        { id: 'rec_1', data: '2026-10-25', valor: 200.0 },
        { id: 'rec_2', data: '2026-11-10', valor: 300.0 },
      ],
    };

    setData(MODULES.examesConvenio, [exameMesmaComp]);
    const fluxo = syncConveniosFluxoConsolidado();

    const unimedNov = fluxo.find(
      (f) => f.convenioConsolidado === 'UNIMED' && f.periodoStart === '2026-10-16'
    );
    expect(unimedNov).toBeDefined();
    expect(unimedNov.valor).toBe(500.0);
    expect(unimedNov.examesIds).toEqual(['ex_unimed_dup']);
    expect(unimedNov.qtdExames).toBe(1);
    expect(unimedNov.data).toBe('2026-11-10');
  });

  it('remove a entrada consolidada da segunda competência quando a segunda data de recebimento é removida', () => {
    const exameComDuas = {
      id: 'ex_remove_rec',
      convenio: 'BRADESCO',
      paciente: 'PACIENTE AJUSTE',
      data: '2026-10-20',
      fluxoLancado: true,
      fluxoValorLancado: 600.0,
      fluxoData: '2026-11-10',
      fluxoRecebimentos: [
        { id: 'rec_1', data: '2026-11-10', valor: 350.0 },
        { id: 'rec_2', data: '2026-12-05', valor: 250.0 },
      ],
    };

    setData(MODULES.examesConvenio, [exameComDuas]);
    let fluxo = syncConveniosFluxoConsolidado();
    expect(fluxo.filter((f) => f.convenioConsolidado === 'COOPEND')).toHaveLength(2);

    // Usuário remove o 2º recebimento
    const exameAtualizado = {
      ...exameComDuas,
      fluxoValorLancado: 350.0,
      fluxoRecebimentos: [{ id: 'rec_1', data: '2026-11-10', valor: 350.0 }],
    };
    setData(MODULES.examesConvenio, [exameAtualizado]);
    fluxo = syncConveniosFluxoConsolidado();

    const coopendEntries = fluxo.filter((f) => f.convenioConsolidado === 'COOPEND');
    expect(coopendEntries).toHaveLength(1);
    expect(coopendEntries[0].periodoStart).toBe('2026-10-16');
    expect(coopendEntries[0].valor).toBe(350.0);
  });
});

