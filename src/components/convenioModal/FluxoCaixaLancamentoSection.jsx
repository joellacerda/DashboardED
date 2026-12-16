import {
  formatDate,
  getTodayISO,
  formatCurrency,
  getAcquisitionPeriod,
  roundCurrency,
} from '../../utils/helpers';

function getReceiptPeriodLabel(dateStr, fallbackLabel) {
  if (dateStr) {
    const parsed = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
    if (!Number.isNaN(parsed.getTime())) {
      return getAcquisitionPeriod(parsed).label;
    }
  }
  return fallbackLabel || '';
}

export default function FluxoCaixaLancamentoSection({
  fluxoPeriod,
  setFluxoPeriod,
  handleNavigateFluxoPeriod,
  handleFluxoDateChange,
  handleFluxoValorChange,
  recebimentos = [],
  totalRecebimentos = 0,
  handleAddRecebimento,
  handleRemoveRecebimento,
  handleUpdateRecebimentoDate,
  handleUpdateRecebimentoValor,
  handleNavigateRecebimentoPeriod,
  consolidationPreviews = [],
  fluxoForm,
  hasError,
  markTouched,
  validationErrors,
  splitCalculations,
  item,
  destinoFluxo,
}) {
  const isMultiRecebimentos = recebimentos.length > 1;
  const firstRec = recebimentos[0] || { id: 'rec_1', data: fluxoForm.data, valor: fluxoForm.valor };
  const diffFromDireito = roundCurrency(totalRecebimentos - (splitCalculations.direitoClinica || 0));

  return (
    <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <div
          style={{
            fontSize: 'var(--text-sm)',
            fontWeight: 700,
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          💵{' '}
          {isMultiRecebimentos
            ? `Lançar Entradas no Fluxo de Caixa (${recebimentos.length} datas de recebimento)`
            : 'Lançar Entrada no Fluxo de Caixa'}
        </div>

        <button
          type="button"
          className="split-quick-btn highlight"
          onClick={handleAddRecebimento}
          title="Dividir o pagamento deste exame em mais de uma data ou competência financeira (ex: parte em novembro e parte em dezembro)"
          style={{ fontWeight: 600 }}
        >
          + Nova Data de Recebimento
        </button>
      </div>

      {/* MODO RECEBIMENTO ÚNICO */}
      {!isMultiRecebimentos && (
        <>
          {/* SELETOR DE PERÍODO / COMPETÊNCIA FINANCEIRA */}
          <div
            style={{
              background: 'var(--color-dark-850)',
              border: '1px solid var(--border-medium)',
              borderRadius: 'var(--radius-md)',
              padding: '0.85rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem',
              }}
            >
              <div>
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--color-emerald)',
                  }}
                >
                  📅 Período de Entrada / Competência Financeira
                </span>
                <div
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--text-secondary)',
                    marginTop: '0.15rem',
                  }}
                >
                  Defina em qual período financeiro este valor deve entrar no Fluxo de Caixa:
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {item.data && (
                  <button
                    type="button"
                    className="split-quick-btn"
                    title="Definir para o período em que o exame foi realizado meses atrás"
                    onClick={() => {
                      try {
                        const p = getAcquisitionPeriod(new Date(item.data.replace(/-/g, '/')));
                        setFluxoPeriod(p);
                        handleFluxoDateChange(item.data);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    Mês do Exame ({formatDate(item.data)})
                  </button>
                )}
                <button
                  type="button"
                  className="split-quick-btn highlight"
                  title="Definir para o período financeiro atual"
                  onClick={() => {
                    const p = getAcquisitionPeriod();
                    setFluxoPeriod(p);
                    handleFluxoDateChange(getTodayISO());
                  }}
                >
                  ⚡ Período Atual
                </button>
              </div>
            </div>

            {/* Botões de navegação de período ◀ [Label] ▶ */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: '0.2rem',
              }}
            >
              <div
                className="period-selector"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-strong)',
                  padding: '0.35rem 0.75rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                }}
              >
                <button
                  type="button"
                  className="period-btn"
                  onClick={() => handleNavigateFluxoPeriod(-1)}
                  title="Período anterior"
                  style={{ fontSize: '1rem', padding: '0.2rem 0.5rem' }}
                >
                  ◀
                </button>
                <span
                  className="period-label"
                  style={{
                    fontWeight: 700,
                    color: 'var(--color-emerald)',
                    fontSize: 'var(--text-sm)',
                    letterSpacing: '0.02em',
                  }}
                >
                  {fluxoPeriod.label}
                </span>
                <button
                  type="button"
                  className="period-btn"
                  onClick={() => handleNavigateFluxoPeriod(1)}
                  title="Próximo período"
                  style={{ fontSize: '1rem', padding: '0.2rem 0.5rem' }}
                >
                  ▶
                </button>
              </div>
            </div>
          </div>

          <div className="modal-form-grid">
            <div className="input-group">
              <label className="input-label">
                Data Específica do Recebimento <span className="required">*</span>
              </label>
              <input
                type="date"
                className={`input-field ${hasError('data') ? 'is-invalid' : ''}`}
                required
                value={firstRec.data}
                onChange={(e) => handleFluxoDateChange(e.target.value)}
                onBlur={() => markTouched('data')}
              />
              {hasError('data') && (
                <div className="input-feedback-error">
                  <span>⚠</span> {validationErrors.data}
                </div>
              )}
            </div>

            <div className="input-group">
              <label className="input-label">
                Valor a Lançar (R$) <span className="required">*</span>{' '}
                <span
                  style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}
                >
                  (Edição manual livre)
                </span>
              </label>
              <input
                type="number"
                className={`input-field ${hasError('valor') ? 'is-invalid' : ''}`}
                required
                min="0"
                step="0.01"
                placeholder="0,00"
                value={firstRec.valor}
                onChange={(e) => handleFluxoValorChange(e.target.value)}
                onBlur={() => markTouched('valor')}
              />
              {hasError('valor') && (
                <div className="input-feedback-error">
                  <span>⚠</span> {validationErrors.valor}
                </div>
              )}
              {splitCalculations.total > 0 && (
                <div className="split-quick-fills">
                  <button
                    type="button"
                    className="split-quick-btn highlight"
                    title={
                      splitCalculations.isPolipectomiaMode
                        ? 'Preenche com o Direito da Clínica (Taxa de sala + 50% polipectomia + 100% alça)'
                        : 'Preenche com o valor líquido que fica com a clínica após descontar o repasse do médico'
                    }
                    onClick={() =>
                      handleFluxoValorChange(
                        splitCalculations.direitoClinica > 0
                          ? splitCalculations.direitoClinica.toFixed(2)
                          : '0.00'
                      )
                    }
                  >
                    {splitCalculations.isPolipectomiaMode
                      ? `⚡ Usar Direito da Clínica (${formatCurrency(splitCalculations.direitoClinica)})`
                      : `⚡ Usar Líquido (${formatCurrency(splitCalculations.direitoClinica)})`}
                  </button>
                  <button
                    type="button"
                    className="split-quick-btn"
                    title={
                      splitCalculations.isPolipectomiaMode
                        ? 'Preenche com o que o convênio pagou diretamente à clínica (Taxa de sala)'
                        : 'Preenche com o valor bruto total recebido pela clínica'
                    }
                    onClick={() =>
                      handleFluxoValorChange(
                        splitCalculations.valClinicaNum > 0
                          ? splitCalculations.valClinicaNum.toFixed(2)
                          : '0.00'
                      )
                    }
                  >
                    {splitCalculations.isPolipectomiaMode
                      ? `⚡ Usar Recebido do Convênio (${formatCurrency(splitCalculations.valClinicaNum)})`
                      : `⚡ Usar Bruto Clínica (${formatCurrency(splitCalculations.valClinicaNum)})`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* MODO MÚLTIPLOS RECEBIMENTOS (EX: PARTE EM NOVEMBRO E PARTE EM DEZEMBRO) */}
      {isMultiRecebimentos && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <div
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--text-secondary)',
              background: 'var(--color-dark-850)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: '0.6rem 0.85rem',
            }}
          >
            Cada recebimento será consolidado automaticamente em{' '}
            <strong style={{ color: 'var(--color-emerald)' }}>{destinoFluxo.display}</strong> na
            competência correspondente à sua data.
          </div>

          {recebimentos.map((rec, idx) => {
            const periodLabel = getReceiptPeriodLabel(rec.data, fluxoPeriod.label);
            const dataFieldKey = `rec_data_${rec.id}`;
            const valorFieldKey = `rec_valor_${rec.id}`;
            const otherSum = roundCurrency(
              recebimentos.reduce(
                (s, r) => (r.id === rec.id ? s : s + (parseFloat(r.valor) || 0)),
                0
              )
            );
            const restanteParaEste = roundCurrency(
              (splitCalculations.direitoClinica || 0) - otherSum
            );

            return (
              <div
                key={rec.id}
                style={{
                  background: 'var(--color-dark-850)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.8rem 0.95rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Recebimento #{idx + 1}
                    </span>

                    <div
                      className="period-selector"
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-strong)',
                        padding: '0.15rem 0.45rem',
                        borderRadius: 'var(--radius-sm)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                      }}
                    >
                      <button
                        type="button"
                        className="period-btn"
                        onClick={() => handleNavigateRecebimentoPeriod(rec.id, -1)}
                        title="Competência anterior"
                        style={{ fontSize: '0.75rem', padding: '0.1rem 0.3rem' }}
                      >
                        ◀
                      </button>
                      <span
                        style={{
                          fontWeight: 600,
                          color: 'var(--color-emerald)',
                          fontSize: 'var(--text-xs)',
                        }}
                      >
                        {periodLabel}
                      </span>
                      <button
                        type="button"
                        className="period-btn"
                        onClick={() => handleNavigateRecebimentoPeriod(rec.id, 1)}
                        title="Próxima competência"
                        style={{ fontSize: '0.75rem', padding: '0.1rem 0.3rem' }}
                      >
                        ▶
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{
                      color: 'var(--color-rose)',
                      padding: '0.2rem 0.5rem',
                      fontSize: 'var(--text-xs)',
                    }}
                    onClick={() => handleRemoveRecebimento(rec.id)}
                    title="Remover esta data de recebimento"
                  >
                    ✕ Remover
                  </button>
                </div>

                <div className="modal-form-grid" style={{ marginTop: 0 }}>
                  <div className="input-group">
                    <label className="input-label">
                      Data do Recebimento #{idx + 1} <span className="required">*</span>
                    </label>
                    <input
                      type="date"
                      className={`input-field ${hasError(dataFieldKey) ? 'is-invalid' : ''}`}
                      required
                      value={rec.data}
                      onChange={(e) => handleUpdateRecebimentoDate(rec.id, e.target.value)}
                      onBlur={() => markTouched(dataFieldKey)}
                    />
                    {hasError(dataFieldKey) && (
                      <div className="input-feedback-error">
                        <span>⚠</span> {validationErrors[dataFieldKey]}
                      </div>
                    )}
                  </div>

                  <div className="input-group">
                    <label className="input-label">
                      Valor a Lançar (R$) <span className="required">*</span>
                    </label>
                    <input
                      type="number"
                      className={`input-field ${hasError(valorFieldKey) ? 'is-invalid' : ''}`}
                      required
                      min="0.01"
                      step="0.01"
                      placeholder="0,00"
                      value={rec.valor}
                      onChange={(e) => handleUpdateRecebimentoValor(rec.id, e.target.value)}
                      onBlur={() => markTouched(valorFieldKey)}
                    />
                    {hasError(valorFieldKey) && (
                      <div className="input-feedback-error">
                        <span>⚠</span> {validationErrors[valorFieldKey]}
                      </div>
                    )}
                    {restanteParaEste > 0 &&
                      Math.abs((parseFloat(rec.valor) || 0) - restanteParaEste) > 0.009 && (
                        <div className="split-quick-fills">
                          <button
                            type="button"
                            className="split-quick-btn highlight"
                            onClick={() =>
                              handleUpdateRecebimentoValor(rec.id, restanteParaEste.toFixed(2))
                            }
                            title="Preenche com o saldo restante para atingir o Direito da Clínica"
                          >
                            ⚡ Completar restante ({formatCurrency(restanteParaEste)})
                          </button>
                        </div>
                      )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* RESUMO DOS RECEBIMENTOS */}
          <div
            style={{
              background: 'var(--color-dark-800)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: '0.65rem 0.9rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              fontSize: 'var(--text-xs)',
            }}
          >
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Total dos Recebimentos: </span>
              <strong style={{ color: 'var(--text-primary)', fontSize: 'var(--text-sm)' }}>
                {formatCurrency(totalRecebimentos)}
              </strong>
            </div>
            {splitCalculations.direitoClinica > 0 && (
              <div>
                {Math.abs(diffFromDireito) <= 0.01 ? (
                  <span style={{ color: 'var(--color-emerald)', fontWeight: 600 }}>
                    ✓ Igual ao Direito da Clínica ({formatCurrency(splitCalculations.direitoClinica)})
                  </span>
                ) : (
                  <span style={{ color: 'var(--color-amber, #f59e0b)', fontWeight: 600 }}>
                    {diffFromDireito < 0
                      ? `Faltam ${formatCurrency(Math.abs(diffFromDireito))} para o Direito da Clínica (${formatCurrency(splitCalculations.direitoClinica)})`
                      : `Excede em ${formatCurrency(diffFromDireito)} o Direito da Clínica (${formatCurrency(splitCalculations.direitoClinica)})`}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PREVIEW DE CONSOLIDAÇÃO + CATEGORIA / TIPO */}
      <div className="modal-form-grid">
        <div className="input-group full-width">
          <label className="input-label">Entrada no Fluxo de Caixa (Consolidada)</label>
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              borderRadius: 'var(--radius-md)',
              padding: '0.75rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.4rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '1.2rem' }}>🏢</span>
                <span
                  style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 'var(--text-sm)' }}
                >
                  Consolidação no Fluxo:{' '}
                  <strong style={{ color: 'var(--color-emerald)', fontSize: 'var(--text-base)' }}>
                    {destinoFluxo.display}
                  </strong>
                </span>
              </div>
              <span className="badge badge-success" style={{ textTransform: 'none' }}>
                {consolidationPreviews.length > 1
                  ? `${consolidationPreviews.length} Competências`
                  : 'Entrada Única'}
              </span>
            </div>

            {consolidationPreviews.length <= 1 ? (
              <>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  {!destinoFluxo.isUnimed &&
                  item?.convenio &&
                  item.convenio.trim().toUpperCase() !== 'COOPEND' ? (
                    <>
                      Este exame do convênio <strong>{item.convenio}</strong> entra no repasse
                      consolidado da <strong>"Coopend"</strong> (cooperativa que repassa todos os
                      convênios exceto Unimed) no período{' '}
                      <strong>{consolidationPreviews[0]?.period.label || fluxoPeriod.label}</strong>.
                    </>
                  ) : (
                    <>
                      No Fluxo de Caixa, este valor é somado à entrada única de{' '}
                      <strong>"{destinoFluxo.display}"</strong> do período{' '}
                      <strong>{consolidationPreviews[0]?.period.label || fluxoPeriod.label}</strong>.
                      Não serão criadas entradas duplicadas.
                    </>
                  )}
                </div>
                {consolidationPreviews[0] && consolidationPreviews[0].currentConsolidatedValor > 0 && (
                  <div
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--text-muted)',
                      borderTop: '1px dashed var(--border-subtle)',
                      paddingTop: '0.4rem',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>
                      Total já acumulado de {destinoFluxo.display}:{' '}
                      <strong>
                        {formatCurrency(consolidationPreviews[0].currentConsolidatedValor)}
                      </strong>
                    </span>
                    {consolidationPreviews[0].valorNovo > 0 && (
                      <span>
                        ➔ Novo total consolidado:{' '}
                        <strong style={{ color: 'var(--color-emerald)' }}>
                          {formatCurrency(consolidationPreviews[0].novoTotalConsolidado)}
                        </strong>
                      </span>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                  marginTop: '0.15rem',
                }}
              >
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  Este exame terá valores consolidados em{' '}
                  <strong>{consolidationPreviews.length} competências</strong> de{' '}
                  <strong>"{destinoFluxo.display}"</strong> no Fluxo de Caixa:
                </div>
                {consolidationPreviews.map((prev) => (
                  <div
                    key={prev.period.start}
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--text-muted)',
                      borderTop: '1px dashed var(--border-subtle)',
                      paddingTop: '0.4rem',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>
                      📅 <strong style={{ color: 'var(--text-primary)' }}>{prev.period.label}</strong>
                      {' — '}
                      <strong style={{ color: 'var(--color-emerald)' }}>
                        {formatCurrency(prev.valorNovo)}
                      </strong>
                    </span>
                    <span>
                      {prev.currentConsolidatedValor > 0 ? (
                        <>
                          Acumulado: <strong>{formatCurrency(prev.currentConsolidatedValor)}</strong>
                          {' ➔ '}
                          <strong style={{ color: 'var(--color-emerald)' }}>
                            {formatCurrency(prev.novoTotalConsolidado)}
                          </strong>
                        </>
                      ) : (
                        <>
                          Nova entrada:{' '}
                          <strong style={{ color: 'var(--color-emerald)' }}>
                            {formatCurrency(prev.novoTotalConsolidado)}
                          </strong>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="input-group">
          <label className="input-label">Categoria</label>
          <input type="text" className="input-field" readOnly value={fluxoForm.categoria} />
        </div>

        <div className="input-group">
          <label className="input-label">Tipo</label>
          <input type="text" className="input-field" readOnly value="Entrada" />
        </div>
      </div>
    </div>
  );
}
