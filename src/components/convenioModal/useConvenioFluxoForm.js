import { useState, useMemo, useEffect } from 'react';
import { useData } from '../../contexts/DataContext';
import {
  roundCurrency,
  getTodayISO,
  getAcquisitionPeriod,
  navigateAcquisitionPeriod,
  isDateInPeriod,
} from '../../utils/helpers';
import { useToast } from '../../contexts/ToastContext';
import { validateDate, validateRequired, validatePositiveNumber } from '../../utils/validation';
import {
  MODULES,
  getConvenioFluxoDestino,
  getConvenioValorInPeriod,
} from '../../utils/storage';

function isConsultaExam(exame) {
  if (!exame) return false;
  const clean = String(exame).trim().toUpperCase();
  return clean === 'CONSULTA' || clean === 'RETORNO' || clean.startsWith('CONSULTA');
}

function getPeriodFromISO(dateStr, fallbackPeriod) {
  if (dateStr) {
    const parsed = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
    if (!Number.isNaN(parsed.getTime())) {
      return getAcquisitionPeriod(parsed);
    }
  }
  return fallbackPeriod || getAcquisitionPeriod();
}

export function useConvenioFluxoForm({ isOpen, item, onClose, onSuccess }) {
  const toast = useToast();
  const {
    fluxoCaixa: fluxoList = [],
    updateItem,
    syncConvenioToDetalhes,
    syncConveniosFluxoConsolidado,
    activeMedicosOptions,
  } = useData();

  const [fluxoPeriod, setFluxoPeriod] = useState(() => getAcquisitionPeriod());
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [recebimentos, setRecebimentos] = useState([
    { id: 'rec_1', data: getTodayISO(), valor: '' },
  ]);
  const [fluxoForm, setFluxoForm] = useState({
    data: getTodayISO(),
    nome: '',
    categoria: 'Convênios / Repasses',
    tipo: 'entrada',
    valor: '',
    valorClinica: '',
    valorMedico: '',
    percentualMedico: 60,
    temDivisaoMedico2: false,
    medico2: '',
    porcentagemMedico1: 87.5,
    porcentagemMedico2: 12.5,
    modoPartilha: 'polipectomia',
    valorTaxaSala: '',
    valorHonorariosBase: '',
    valorPolipectomia: '',
    valorAcessorio: '',
    pctPolipectomiaClinica: 50,
  });

  const markTouched = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const totalRecebimentos = useMemo(() => {
    return roundCurrency(
      recebimentos.reduce((sum, rec) => sum + (parseFloat(rec.valor) || 0), 0)
    );
  }, [recebimentos]);

  const validationErrors = useMemo(() => {
    const errs = {};
    const isConsulta = isConsultaExam(item?.exame);
    const isMulti = recebimentos.length > 1;

    recebimentos.forEach((rec, idx) => {
      const labelSuffix = isMulti ? ` (#${idx + 1})` : '';
      const dateErr = validateDate(rec.data, `Data do recebimento${labelSuffix}`);
      if (dateErr) {
        errs[`rec_data_${rec.id}`] = dateErr;
        if (idx === 0) errs.data = dateErr;
      }

      const valorCandidate =
        !isMulti &&
        isConsulta &&
        (rec.valor === '' || rec.valor === null || rec.valor === undefined)
          ? '0'
          : rec.valor;
      const allowZero = !isMulti;
      const valorErr = validatePositiveNumber(
        valorCandidate,
        `Valor a lançar${labelSuffix}`,
        allowZero
      );
      if (valorErr) {
        errs[`rec_valor_${rec.id}`] = valorErr;
        if (idx === 0) errs.valor = valorErr;
      }
    });

    const nomeErr = validateRequired(fluxoForm.nome, 'Descrição do lançamento');
    if (nomeErr) errs.nome = nomeErr;

    if (fluxoForm.temDivisaoMedico2) {
      const med2Err = validateRequired(fluxoForm.medico2, 'Segundo médico');
      if (med2Err) {
        errs.medico2 = med2Err;
      } else if (
        item &&
        item.medico &&
        item.medico.trim().toUpperCase() === (fluxoForm.medico2 || '').trim().toUpperCase()
      ) {
        errs.medico2 = 'O 2º médico deve ser diferente do médico realizante.';
      }
    }

    const numericFields = [
      ['valorTaxaSala', 'Taxa de Sala'],
      ['valorHonorariosBase', 'Honorários Base'],
      ['valorPolipectomia', 'Valor de Polipectomia'],
      ['valorAcessorio', 'Valor de Acessório'],
      ['valorClinica', 'Valor Clínica'],
      ['valorMedico', 'Valor Médico'],
    ];
    for (const [k, label] of numericFields) {
      if (fluxoForm[k] !== '' && fluxoForm[k] !== null && fluxoForm[k] !== undefined) {
        const n = Number(fluxoForm[k]);
        if (!Number.isFinite(n) || n < 0) {
          errs[k] = `${label} não pode ser negativo.`;
        }
      }
    }

    return errs;
  }, [fluxoForm, recebimentos, item]);

  const hasError = (field) => Boolean((submitted || touched[field]) && validationErrors[field]);

  const medicosOptions = activeMedicosOptions;
  const destinoFluxo = useMemo(() => getConvenioFluxoDestino(item?.convenio), [item?.convenio]);

  const findConsolidatedEntryForPeriod = (periodObj) => {
    if (!destinoFluxo.key || !periodObj?.start) return null;
    const expectedSyncId = `conv_cons_${destinoFluxo.key.toLowerCase()}_${periodObj.start.replace(/-/g, '')}`;
    return fluxoList.find((f) => {
      if (!f) return false;
      if (f.id === expectedSyncId) return true;
      const fConvenioKey =
        f.convenioConsolidado || (f.nome ? f.nome.trim().toUpperCase() : '');
      if (fConvenioKey !== destinoFluxo.key) return false;

      const fPeriodStart = f.periodoStart || f.periodStart;
      if (fPeriodStart) {
        return fPeriodStart === periodObj.start;
      }
      return isDateInPeriod(f.data, periodObj);
    });
  };

  const consolidationPreviews = useMemo(() => {
    if (!destinoFluxo.key) return [];
    const byPeriod = new Map();

    recebimentos.forEach((rec) => {
      const p = getPeriodFromISO(rec.data, fluxoPeriod);
      if (!p || !p.start) return;
      if (!byPeriod.has(p.start)) {
        byPeriod.set(p.start, {
          period: p,
          valorNovo: 0,
          qtdParcelas: 0,
        });
      }
      const entry = byPeriod.get(p.start);
      entry.valorNovo = roundCurrency(entry.valorNovo + (parseFloat(rec.valor) || 0));
      entry.qtdParcelas += 1;
    });

    return Array.from(byPeriod.values())
      .sort((a, b) => a.period.start.localeCompare(b.period.start))
      .map((entry) => {
        const consolidated = findConsolidatedEntryForPeriod(entry.period);
        const currentValor = consolidated ? Number(consolidated.valor || 0) : 0;
        const previousExamValor = item ? getConvenioValorInPeriod(item, entry.period) : 0;
        const novoTotal = Math.max(
          0,
          roundCurrency(currentValor - previousExamValor + entry.valorNovo)
        );
        return {
          ...entry,
          currentConsolidatedValor: currentValor,
          previousExamValor,
          novoTotalConsolidado: novoTotal,
        };
      });
  }, [destinoFluxo.key, recebimentos, fluxoPeriod, fluxoList, item]);

  const currentConsolidatedEntry = useMemo(
    () => findConsolidatedEntryForPeriod(fluxoPeriod),
    [destinoFluxo.key, fluxoPeriod, fluxoList]
  );

  const currentConsolidatedValor = currentConsolidatedEntry
    ? Number(currentConsolidatedEntry.valor || 0)
    : 0;

  const isItemInSelectedFluxoPeriod = useMemo(() => {
    if (!item || !item.fluxoLancado) return false;
    if (getConvenioValorInPeriod(item, fluxoPeriod) > 0) return true;
    if (Array.isArray(currentConsolidatedEntry?.examesIds)) {
      return currentConsolidatedEntry.examesIds.includes(item.id);
    }
    if (item.fluxoPeriodoStart) {
      return item.fluxoPeriodoStart === fluxoPeriod.start;
    }
    return isDateInPeriod(item.fluxoData || item.data, fluxoPeriod);
  }, [item, currentConsolidatedEntry, fluxoPeriod]);

  useEffect(() => {
    if (!isOpen || !item) {
      setTouched({});
      setSubmitted(false);
      return;
    }

    setTouched({});
    setSubmitted(false);

    const isConsulta = isConsultaExam(item.exame);
    const initialValorClinica =
      item.valorClinica !== undefined && item.valorClinica !== null && item.valorClinica !== ''
        ? String(item.valorClinica)
        : isConsulta
          ? '0'
          : '';
    const initialValorMedico =
      item.valorMedico !== undefined && item.valorMedico !== null ? String(item.valorMedico) : '';
    const initialPct =
      item.percentualMedico !== undefined && item.percentualMedico !== null
        ? isConsulta && Number(item.percentualMedico) === 60 && !item.valorClinica
          ? 100
          : Number(item.percentualMedico)
        : isConsulta
          ? 100
          : 60;

    const initialTemDivisao2 = Boolean(item.temDivisaoMedico2 || item.medico2);
    const initialMedico2 = item.medico2 || '';
    const initialPct1 =
      item.porcentagemMedico1 !== undefined && item.porcentagemMedico1 !== null
        ? Number(item.porcentagemMedico1)
        : 87.5;
    const initialPct2 =
      item.porcentagemMedico2 !== undefined && item.porcentagemMedico2 !== null
        ? Number(item.porcentagemMedico2)
        : 12.5;

    const initialValor =
      item.fluxoValorLancado !== undefined && item.fluxoValorLancado !== null
        ? String(item.fluxoValorLancado)
        : initialValorClinica;
    const initialData = item.fluxoData || item.data || getTodayISO();

    let initialRecebimentos;
    if (Array.isArray(item.fluxoRecebimentos) && item.fluxoRecebimentos.length > 0) {
      initialRecebimentos = item.fluxoRecebimentos.map((rec, idx) => ({
        id: rec.id || `rec_${idx + 1}`,
        data: rec.data || initialData,
        valor: rec.valor !== undefined && rec.valor !== null ? String(rec.valor) : '',
      }));
    } else {
      initialRecebimentos = [
        {
          id: 'rec_1',
          data: initialData,
          valor: initialValor,
        },
      ];
    }

    setRecebimentos(initialRecebimentos);

    const firstDate = initialRecebimentos[0]?.data || initialData;
    const initPeriod = getPeriodFromISO(firstDate);
    setFluxoPeriod(initPeriod);

    const initialModo = item.modoPartilha || 'polipectomia';
    const initialTaxaSala =
      item.valorTaxaSala !== undefined && item.valorTaxaSala !== null
        ? String(item.valorTaxaSala)
        : initialModo === 'polipectomia'
          ? initialValorClinica
          : '';
    const initialHonorariosBase =
      item.valorHonorariosBase !== undefined && item.valorHonorariosBase !== null
        ? String(item.valorHonorariosBase)
        : '';
    const initialValorPolipectomia =
      item.valorPolipectomia !== undefined && item.valorPolipectomia !== null
        ? String(item.valorPolipectomia)
        : '';
    const initialValorAcessorio =
      item.valorAcessorio !== undefined && item.valorAcessorio !== null
        ? String(item.valorAcessorio)
        : '';
    const initialPctPolip =
      item.pctPolipectomiaClinica !== undefined && item.pctPolipectomiaClinica !== null
        ? Number(item.pctPolipectomiaClinica)
        : 50;

    setFluxoForm({
      data: firstDate,
      nome: destinoFluxo.display || 'COOPEND',
      categoria: 'Convênios / Repasses',
      tipo: 'entrada',
      valor: initialRecebimentos[0]?.valor ?? initialValor,
      valorClinica: initialValorClinica,
      valorMedico: initialValorMedico,
      percentualMedico: initialPct,
      temDivisaoMedico2: initialTemDivisao2,
      medico2: initialMedico2,
      porcentagemMedico1: initialPct1,
      porcentagemMedico2: initialPct2,
      modoPartilha: initialModo,
      valorTaxaSala: initialTaxaSala,
      valorHonorariosBase: initialHonorariosBase,
      valorPolipectomia: initialValorPolipectomia,
      valorAcessorio: initialValorAcessorio,
      pctPolipectomiaClinica: initialPctPolip,
    });
  }, [isOpen, item, destinoFluxo.display]);

  const handleNavigateFluxoPeriod = (direction) => {
    const nextPeriod = navigateAcquisitionPeriod(fluxoPeriod, direction);
    setFluxoPeriod(nextPeriod);
    const today = getTodayISO();
    const nextDate = isDateInPeriod(today, nextPeriod) ? today : nextPeriod.start;
    setFluxoForm((prev) => ({ ...prev, data: nextDate }));
    setRecebimentos((prev) =>
      prev.length > 0 ? [{ ...prev[0], data: nextDate }, ...prev.slice(1)] : prev
    );
  };

  const handleFluxoDateChange = (dateVal) => {
    setFluxoForm((prev) => ({ ...prev, data: dateVal }));
    setRecebimentos((prev) =>
      prev.length > 0 ? [{ ...prev[0], data: dateVal }, ...prev.slice(1)] : prev
    );
    if (dateVal) {
      const p = getPeriodFromISO(dateVal, fluxoPeriod);
      if (p && p.start && p.end) {
        setFluxoPeriod(p);
      }
    }
  };

  const handleFluxoValorChange = (val) => {
    setFluxoForm((prev) => ({ ...prev, valor: val }));
    setRecebimentos((prev) =>
      prev.length > 0 ? [{ ...prev[0], valor: val }, ...prev.slice(1)] : prev
    );
  };

  const splitCalculations = useMemo(() => {
    const isPolipectomiaMode = fluxoForm.modoPartilha === 'polipectomia';

    let valClinicaNum = 0;
    let valMedicoNum = 0;
    let total = 0;
    let direitoClinica = 0;
    let totalHonorariosMedicos = 0;
    let pctMedicoTotal = 0;
    let pctClinica = 0;

    const taxaSalaNum = parseFloat(fluxoForm.valorTaxaSala) || 0;
    const honorariosBaseNum = parseFloat(fluxoForm.valorHonorariosBase) || 0;
    const polipectomiaNum = parseFloat(fluxoForm.valorPolipectomia) || 0;
    const acessorioNum = parseFloat(fluxoForm.valorAcessorio) || 0;
    const pctPolipClinica = Number(fluxoForm.pctPolipectomiaClinica ?? 50);
    const pctPolipMedico = Math.max(0, 100 - pctPolipClinica);

    const partePolipClinica = roundCurrency((polipectomiaNum * pctPolipClinica) / 100);
    const partePolipMedico = roundCurrency(polipectomiaNum - partePolipClinica);
    const parteAcessorioClinica = roundCurrency(acessorioNum);

    if (isPolipectomiaMode) {
      total = roundCurrency(taxaSalaNum + honorariosBaseNum + polipectomiaNum + acessorioNum);
      valClinicaNum = roundCurrency(taxaSalaNum);
      valMedicoNum = roundCurrency(honorariosBaseNum + polipectomiaNum + acessorioNum);

      direitoClinica = roundCurrency(taxaSalaNum + partePolipClinica + parteAcessorioClinica);
      totalHonorariosMedicos = roundCurrency(honorariosBaseNum + partePolipMedico);

      pctMedicoTotal = total > 0 ? Math.round((totalHonorariosMedicos / total) * 100) : 0;
      pctClinica = total > 0 ? 100 - pctMedicoTotal : 0;
    } else {
      valClinicaNum = roundCurrency(parseFloat(fluxoForm.valorClinica) || 0);
      valMedicoNum = roundCurrency(parseFloat(fluxoForm.valorMedico) || 0);
      total = roundCurrency(valClinicaNum + valMedicoNum);
      pctMedicoTotal = Number(fluxoForm.percentualMedico) || 0;
      pctClinica = Math.max(0, 100 - pctMedicoTotal);
      totalHonorariosMedicos = roundCurrency((total * pctMedicoTotal) / 100);
      direitoClinica = roundCurrency(total - totalHonorariosMedicos);
    }

    const temDivisao2 = Boolean(fluxoForm.temDivisaoMedico2);
    const pctMed1 = temDivisao2 ? Number(fluxoForm.porcentagemMedico1) || 0 : 100;
    const pctMed2 = temDivisao2 ? Number(fluxoForm.porcentagemMedico2) || 0 : 0;

    const direitoMedico1 = roundCurrency((totalHonorariosMedicos * pctMed1) / 100);
    const direitoMedico2 = temDivisao2 ? roundCurrency(totalHonorariosMedicos - direitoMedico1) : 0;

    const diferencaMedico1 = roundCurrency(direitoMedico1 - valMedicoNum);
    const valorDevolverClinica = diferencaMedico1 < 0 ? roundCurrency(Math.abs(diferencaMedico1)) : 0;
    const repasseTotalMedicos = roundCurrency(Math.max(0, diferencaMedico1) + direitoMedico2);

    return {
      isPolipectomiaMode,
      taxaSalaNum,
      honorariosBaseNum,
      polipectomiaNum,
      acessorioNum,
      pctPolipClinica,
      pctPolipMedico,
      partePolipClinica,
      partePolipMedico,
      parteAcessorioClinica,
      valClinicaNum,
      valMedicoNum,
      total,
      pctMedicoTotal,
      pctClinica,
      totalHonorariosMedicos,
      direitoClinica,
      temDivisao2,
      pctMed1,
      pctMed2,
      direitoMedico1,
      direitoMedico2,
      diferencaMedico1,
      valorDevolverClinica,
      repasseTotalMedicos,
    };
  }, [fluxoForm]);

  const handleAddRecebimento = () => {
    const lastRec = recebimentos[recebimentos.length - 1];
    const lastPeriod = getPeriodFromISO(lastRec?.data, fluxoPeriod);
    const nextPeriod = navigateAcquisitionPeriod(lastPeriod, 1);
    const today = getTodayISO();
    const suggestedDate = isDateInPeriod(today, nextPeriod) ? today : nextPeriod.start;
    const remaining = roundCurrency(splitCalculations.direitoClinica - totalRecebimentos);
    const suggestedValor = remaining > 0 ? remaining.toFixed(2) : '';

    setRecebimentos((prev) => [
      ...prev,
      {
        id: `rec_${Date.now()}_${prev.length + 1}`,
        data: suggestedDate,
        valor: suggestedValor,
      },
    ]);
  };

  const handleRemoveRecebimento = (recId) => {
    setRecebimentos((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((r) => r.id !== recId);
      if (next.length > 0) {
        setFluxoForm((f) => ({ ...f, data: next[0].data, valor: next[0].valor }));
        setFluxoPeriod(getPeriodFromISO(next[0].data, fluxoPeriod));
      }
      return next;
    });
  };

  const handleUpdateRecebimentoDate = (recId, dateVal) => {
    setRecebimentos((prev) =>
      prev.map((r, idx) => {
        if (r.id !== recId) return r;
        if (idx === 0) {
          setFluxoForm((f) => ({ ...f, data: dateVal }));
          if (dateVal) {
            setFluxoPeriod(getPeriodFromISO(dateVal, fluxoPeriod));
          }
        }
        return { ...r, data: dateVal };
      })
    );
  };

  const handleUpdateRecebimentoValor = (recId, valorVal) => {
    setRecebimentos((prev) =>
      prev.map((r, idx) => {
        if (r.id !== recId) return r;
        if (idx === 0) {
          setFluxoForm((f) => ({ ...f, valor: valorVal }));
        }
        return { ...r, valor: valorVal };
      })
    );
  };

  const handleNavigateRecebimentoPeriod = (recId, direction) => {
    setRecebimentos((prev) =>
      prev.map((r, idx) => {
        if (r.id !== recId) return r;
        const currPeriod = getPeriodFromISO(r.data, fluxoPeriod);
        const nextPeriod = navigateAcquisitionPeriod(currPeriod, direction);
        const today = getTodayISO();
        const nextDate = isDateInPeriod(today, nextPeriod) ? today : nextPeriod.start;
        if (idx === 0) {
          setFluxoPeriod(nextPeriod);
          setFluxoForm((f) => ({ ...f, data: nextDate }));
        }
        return { ...r, data: nextDate };
      })
    );
  };

  const handleSave = (e) => {
    if (e) e.preventDefault();
    setSubmitted(true);
    if (Object.keys(validationErrors).length > 0) {
      const firstError = Object.values(validationErrors)[0];
      toast.warning(firstError || 'Por favor, preencha os campos destacados em vermelho.');
      return;
    }
    if (!item) return;

    const normalizedRecebimentos = recebimentos.map((rec, idx) => {
      const p = getPeriodFromISO(rec.data, fluxoPeriod);
      return {
        id: rec.id || `rec_${idx + 1}`,
        data: rec.data,
        valor: roundCurrency(parseFloat(rec.valor) || 0),
        periodoStart: p.start,
        periodoEnd: p.end,
        periodoLabel: p.label,
      };
    });

    const totalValorLancado = roundCurrency(
      normalizedRecebimentos.reduce((sum, r) => sum + r.valor, 0)
    );
    const primaryRec = normalizedRecebimentos[0];
    const displayNome = destinoFluxo.display || 'COOPEND';

    const updatedItem = {
      ...item,
      valorClinica: splitCalculations.valClinicaNum,
      valorMedico: splitCalculations.valMedicoNum,
      percentualMedico: splitCalculations.pctMedicoTotal,
      modoPartilha: fluxoForm.modoPartilha,
      valorTaxaSala: roundCurrency(splitCalculations.taxaSalaNum),
      valorHonorariosBase: roundCurrency(splitCalculations.honorariosBaseNum),
      valorPolipectomia: roundCurrency(splitCalculations.polipectomiaNum),
      valorAcessorio: roundCurrency(splitCalculations.acessorioNum),
      pctPolipectomiaClinica: Number(fluxoForm.pctPolipectomiaClinica ?? 50),
      valorCompensacaoClinica: roundCurrency(splitCalculations.valorDevolverClinica),
      direitoClinica: roundCurrency(splitCalculations.direitoClinica),
      direitoMedico: roundCurrency(splitCalculations.totalHonorariosMedicos),
      temDivisaoMedico2: fluxoForm.temDivisaoMedico2,
      medico2: fluxoForm.temDivisaoMedico2 ? (fluxoForm.medico2 || '').trim().toUpperCase() : '',
      porcentagemMedico1: fluxoForm.temDivisaoMedico2 ? Number(fluxoForm.porcentagemMedico1) || 0 : 100,
      porcentagemMedico2: fluxoForm.temDivisaoMedico2 ? Number(fluxoForm.porcentagemMedico2) || 0 : 0,
      valorRepasseMedico1:
        splitCalculations.diferencaMedico1 > 0 ? roundCurrency(splitCalculations.diferencaMedico1) : 0,
      valorRepasseMedico2:
        splitCalculations.direitoMedico2 > 0 ? roundCurrency(splitCalculations.direitoMedico2) : 0,
      valorRepasse:
        splitCalculations.repasseTotalMedicos > 0 ? roundCurrency(splitCalculations.repasseTotalMedicos) : 0,
      fluxoLancado: true,
      fluxoValorLancado: totalValorLancado,
      fluxoData: primaryRec.data,
      fluxoPeriodoLabel: primaryRec.periodoLabel,
      fluxoPeriodoStart: primaryRec.periodoStart,
      fluxoPeriodoEnd: primaryRec.periodoEnd,
      fluxoNome: displayNome,
      fluxoRecebimentos: normalizedRecebimentos,
    };
    updateItem(MODULES.examesConvenio, item.id, updatedItem);
    syncConvenioToDetalhes(updatedItem);
    syncConveniosFluxoConsolidado();

    toast.success(
      normalizedRecebimentos.length > 1
        ? `Partilha salva! ${normalizedRecebimentos.length} recebimentos consolidados em "${displayNome}" no Fluxo de Caixa.`
        : `Partilha salva! Valor consolidado em "${displayNome}" no Fluxo de Caixa.`
    );
    if (onSuccess) onSuccess();
    onClose();
  };

  const handleDesvincularFluxo = () => {
    const updatedItem = {
      ...item,
      fluxoLancado: false,
      fluxoValorLancado: 0,
      fluxoRecebimentos: [],
    };
    updateItem(MODULES.examesConvenio, item.id, updatedItem);
    syncConvenioToDetalhes(updatedItem);
    syncConveniosFluxoConsolidado();
    toast.success('Lançamento desvinculado do Fluxo de Caixa.');
    if (onSuccess) onSuccess();
    onClose();
  };

  return {
    fluxoPeriod,
    setFluxoPeriod,
    handleNavigateFluxoPeriod,
    handleFluxoDateChange,
    handleFluxoValorChange,
    recebimentos,
    totalRecebimentos,
    handleAddRecebimento,
    handleRemoveRecebimento,
    handleUpdateRecebimentoDate,
    handleUpdateRecebimentoValor,
    handleNavigateRecebimentoPeriod,
    consolidationPreviews,
    fluxoForm,
    setFluxoForm,
    touched,
    markTouched,
    submitted,
    validationErrors,
    hasError,
    medicosOptions,
    destinoFluxo,
    currentConsolidatedValor,
    isItemInSelectedFluxoPeriod,
    splitCalculations,
    handleSave,
    handleDesvincularFluxo,
  };
}
