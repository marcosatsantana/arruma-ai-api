/*
 * Gera a página HTML do relatório inteligente (com gráficos Chart.js).
 * Recebe o mesmo objeto que o endpoint devolve em JSON.
 */

// Evita que textos vindos do banco (nomes, bairros...) virem HTML
const esc = texto => String(texto ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const formatarData = data => data.split('-').reverse().join('/');
const valorOuTraco = (valor, sufixo = '') => (valor === null || valor === undefined ? '—' : `${valor}${sufixo}`);

const CORES_INDICE = { 'Ótimo': '#16a34a', 'Bom': '#2563eb', 'Atenção': '#d97706', 'Crítico': '#dc2626' };
const ICONES = { alerta: '⚠', atencao: '●', positivo: '✔', info: 'ℹ' };

function cartao(titulo, valor, detalhe = '') {
    return `<div class="card kpi"><span>${esc(titulo)}</span><strong>${esc(valor)}</strong><small>${esc(detalhe)}</small></div>`;
}

function destaque(d) {
    return `<div class="destaque ${esc(d.tipo)}"><b>${ICONES[d.tipo] || ''}</b>
        <div><h4>${esc(d.titulo)}</h4><p>${esc(d.mensagem)}</p></div></div>`;
}

function tabela(colunas, linhas, vazio) {
    if (!linhas.length) return `<p class="vazio">${esc(vazio)}</p>`;
    return `<table><thead><tr>${colunas.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${linhas.map(l => `<tr>${l.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function secaoEquipe(equipe) {
    const prestadores = tabela(
        ['Prestador', 'Atua em', 'O.S. recebidas', 'O.S. concluídas', 'Em aberto', 'Tempo médio'],
        equipe.prestadores.map(p => [p.nome, p.categorias.join(', ') || '—', p.os_recebidas, p.os_concluidas,
            p.os_em_aberto, valorOuTraco(p.tempo_medio_horas, 'h')]),
        'Nenhum prestador recebeu ou concluiu O.S. no período.'
    );
    const administradores = tabela(
        ['Administrador', 'Cargo', 'Ocorrências validadas'],
        equipe.administradores.map(a => [a.nome, a.cargo || '—', a.ocorrencias_validadas]),
        'Nenhuma ocorrência foi validada no período.'
    );
    return `<section class="card equipe"><h3>Equipe que atuou nos casos</h3>
        <h4>Prestadores de serviço</h4>${prestadores}
        <h4>Administração</h4>${administradores}</section>`;
}

function grafico(id, titulo, largo = false) {
    return `<div class="card grafico${largo ? ' largo' : ''}"><h3>${esc(titulo)}</h3><div class="area"><canvas id="${id}"></canvas></div></div>`;
}

function gerarHtml(relatorio) {
    const { periodo, indice_eficiencia: indice, resumo, destaques, equipe, graficos } = relatorio;
    const corIndice = CORES_INDICE[indice.classificacao];
    // Dados para os gráficos; "<" é escapado para não fechar a tag <script>
    const dados = JSON.stringify({ graficos, indice: indice.valor, corIndice }).replace(/</g, '\\u003c');

    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Relatório Inteligente · Arruma Aí</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f1f5f9; color: #0f172a; }
  header { background: linear-gradient(120deg, #0f766e, #1d4ed8); color: #fff; padding: 32px 40px 72px; }
  header h1 { margin: 0; font-size: 28px; }
  header p { margin: 6px 0 0; opacity: .85; }
  main { max-width: 1200px; margin: -48px auto 40px; padding: 0 20px; display: grid; gap: 20px; }
  .card { background: #fff; border-radius: 14px; padding: 20px; box-shadow: 0 4px 18px rgba(15, 23, 42, .08); }
  .linha { display: grid; gap: 20px; grid-template-columns: 320px 1fr; }
  .kpis { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
  .kpi { display: flex; flex-direction: column; gap: 4px; }
  .kpi span { font-size: 13px; color: #64748b; }
  .kpi strong { font-size: 30px; }
  .kpi small { color: #94a3b8; min-height: 16px; }
  .indice { text-align: center; }
  .indice h3, .grafico h3, .destaques h3 { margin: 0 0 12px; font-size: 16px; }
  .indice .medidor { position: relative; height: 150px; }
  .indice .nota { position: absolute; left: 0; right: 0; bottom: 6px; font-size: 40px; font-weight: 700; }
  .indice .selo { display: inline-block; margin-top: 8px; padding: 4px 14px; border-radius: 999px; color: #fff; font-weight: 600; }
  .indice ul { list-style: none; padding: 0; margin: 14px 0 0; font-size: 13px; color: #475569; text-align: left; }
  .indice li { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px dashed #e2e8f0; }
  .destaques .lista { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
  .destaque { display: flex; gap: 12px; padding: 12px 14px; border-radius: 10px; border-left: 5px solid; }
  .destaque b { font-size: 20px; line-height: 1; }
  .destaque h4 { margin: 0 0 4px; font-size: 14px; }
  .destaque p { margin: 0; font-size: 13px; color: #334155; }
  .alerta { background: #fef2f2; border-color: #dc2626; color: #b91c1c; }
  .atencao { background: #fffbeb; border-color: #d97706; color: #b45309; }
  .positivo { background: #f0fdf4; border-color: #16a34a; color: #15803d; }
  .info { background: #eff6ff; border-color: #2563eb; color: #1d4ed8; }
  .graficos { display: grid; gap: 20px; grid-template-columns: repeat(2, 1fr); }
  .grafico.largo { grid-column: 1 / -1; }
  .grafico .area { position: relative; height: 260px; }
  .equipe h3 { margin: 0 0 4px; font-size: 16px; }
  .equipe h4 { margin: 16px 0 8px; font-size: 13px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
  .equipe table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .equipe th { text-align: left; color: #64748b; font-weight: 600; padding: 8px; border-bottom: 2px solid #e2e8f0; }
  .equipe td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
  .equipe .vazio { color: #94a3b8; margin: 0; }
  footer { text-align: center; color: #94a3b8; font-size: 12px; padding-bottom: 30px; }
  @media (max-width: 860px) { .linha, .graficos { grid-template-columns: 1fr; } header { padding: 24px 16px 64px; } }
</style>
</head>
<body>
<header>
  <h1>Relatório Inteligente</h1>
  <p>Arruma Aí · últimos ${periodo.dias} dias (${formatarData(periodo.inicio)} a ${formatarData(periodo.fim)})</p>
</header>
<main>
  <section class="kpis">
    ${cartao('Ocorrências registradas', valorOuTraco(resumo.ocorrencias_registradas), 'no período')}
    ${cartao('Resolvidas', valorOuTraco(resumo.ocorrencias_resolvidas), 'no período')}
    ${cartao('Dentro do prazo', valorOuTraco(resumo.percentual_no_prazo, '%'), 'das resolvidas')}
    ${cartao('Tempo médio', valorOuTraco(resumo.tempo_medio_resolucao_horas, 'h'), 'até a resolução')}
    ${cartao('Em aberto agora', valorOuTraco(resumo.em_aberto_agora), `${valorOuTraco(resumo.atrasadas_agora)} atrasada(s)`)}
    ${cartao('O.S. sem prestador', valorOuTraco(resumo.os_sem_prestador), 'aguardando vínculo')}
  </section>

  <section class="linha">
    <div class="card indice">
      <h3>Índice de eficiência</h3>
      <div class="medidor"><canvas id="medidor"></canvas><div class="nota">${indice.valor}</div></div>
      <span class="selo" style="background:${corIndice}">${esc(indice.classificacao)}</span>
      <ul>${indice.composicao.map(c => `<li><span>${esc(c.criterio)} (${c.peso}%)</span><b>${valorOuTraco(c.nota)}</b></li>`).join('')}</ul>
    </div>
    <div class="card destaques">
      <h3>Destaques automáticos</h3>
      <div class="lista">${destaques.map(destaque).join('')}</div>
    </div>
  </section>

  ${secaoEquipe(equipe)}

  <section class="graficos">
    ${grafico('evolucao', 'Abertas × resolvidas por dia', true)}
    ${grafico('categorias', 'Ocorrências por categoria')}
    ${grafico('status', 'Situação das ocorrências do período')}
    ${grafico('semana', 'Demanda por dia da semana')}
    ${grafico('bairros', 'Bairros com mais ocorrências')}
    ${grafico('prestadores', 'Carga dos prestadores', true)}
  </section>
</main>
<footer>Gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</footer>

<script>
  const { graficos, indice, corIndice } = ${dados};
  const PALETA = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];
  Chart.defaults.font.family = '"Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  Chart.defaults.maintainAspectRatio = false;
  // Em períodos longos os pontos poluem o gráfico de linha
  const raioDoPonto = graficos.evolucao_diaria.length > 45 ? 0 : 3;

  // Medidor do índice (meia rosca)
  new Chart(document.getElementById('medidor'), {
    type: 'doughnut',
    data: { datasets: [{ data: [indice, 100 - indice], backgroundColor: [corIndice, '#e2e8f0'], borderWidth: 0 }] },
    options: { rotation: -90, circumference: 180, cutout: '72%', plugins: { tooltip: { enabled: false } } }
  });

  new Chart(document.getElementById('evolucao'), {
    type: 'line',
    data: {
      labels: graficos.evolucao_diaria.map(d => d.data.slice(8, 10) + '/' + d.data.slice(5, 7)),
      datasets: [
        { label: 'Abertas', data: graficos.evolucao_diaria.map(d => d.abertas), borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,.12)', fill: true, tension: .3, pointRadius: raioDoPonto },
        { label: 'Resolvidas', data: graficos.evolucao_diaria.map(d => d.resolvidas), borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,.12)', fill: true, tension: .3, pointRadius: raioDoPonto }
      ]
    },
    options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  new Chart(document.getElementById('categorias'), {
    type: 'doughnut',
    data: {
      labels: graficos.por_categoria.map(c => c.categoria),
      datasets: [{ data: graficos.por_categoria.map(c => c.total), backgroundColor: PALETA }]
    },
    options: { plugins: { legend: { position: 'right' } } }
  });

  new Chart(document.getElementById('status'), {
    type: 'pie',
    data: {
      labels: graficos.por_status.map(s => s.status),
      datasets: [{ data: graficos.por_status.map(s => s.total), backgroundColor: PALETA.slice(2) }]
    },
    options: { plugins: { legend: { position: 'right' } } }
  });

  new Chart(document.getElementById('semana'), {
    type: 'bar',
    data: {
      labels: graficos.por_dia_da_semana.map(d => d.dia),
      datasets: [{ label: 'Ocorrências', data: graficos.por_dia_da_semana.map(d => d.total), backgroundColor: '#0891b2', borderRadius: 6 }]
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  new Chart(document.getElementById('bairros'), {
    type: 'bar',
    data: {
      labels: graficos.top_bairros.map(b => b.bairro),
      datasets: [{ label: 'Ocorrências', data: graficos.top_bairros.map(b => b.total), backgroundColor: '#7c3aed', borderRadius: 6 }]
    },
    options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  new Chart(document.getElementById('prestadores'), {
    type: 'bar',
    data: {
      labels: graficos.carga_prestadores.map(p => p.nome),
      datasets: [
        { label: 'O.S. em aberto', data: graficos.carga_prestadores.map(p => p.os_em_aberto), backgroundColor: '#d97706', borderRadius: 6 },
        { label: 'O.S. concluídas', data: graficos.carga_prestadores.map(p => p.os_concluidas), backgroundColor: '#16a34a', borderRadius: 6 }
      ]
    },
    options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
</script>
</body>
</html>`;
}

module.exports = { gerarHtml };
