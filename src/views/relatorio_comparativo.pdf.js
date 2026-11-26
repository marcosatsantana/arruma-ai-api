/*
 * PDF do relatório comparativo (mês a mês ou ano a ano).
 * Recebe o mesmo objeto que o endpoint devolve em JSON e devolve um Buffer.
 * Os blocos visuais (cards, tabela, gráficos...) estão em pdf.componentes.js.
 */
const {
    MARGEM, LARGURA, COR,
    formatarData, cabecalho, tituloSecao, cartao, tabela, graficoBarras, quadroGrafico, criarPdf
} = require('./pdf.componentes');

const COR_ANTERIOR = '#cbd5e1'; // período anterior sempre em cinza, o atual em azul

// Como mostrar o valor de acordo com a unidade do indicador
function formatarValor(valor, unidade) {
    if (valor === null || valor === undefined) return '—';
    if (unidade === 'percentual') return `${valor}%`;
    if (unidade === 'horas') return `${valor}h`;
    return String(valor);
}

const comSinal = valor => (valor > 0 ? `+${valor}` : String(valor));

// Texto e cor da coluna "Avaliação"
function avaliacao(item) {
    if (item.avaliacao === 'melhorou') return { texto: 'Melhorou', cor: COR.verde, negrito: true };
    if (item.avaliacao === 'piorou') return { texto: 'Piorou', cor: COR.vermelho, negrito: true };
    if (item.tendencia === 'estavel') return { texto: 'Sem variação', cor: COR.suave };
    return { texto: item.tendencia === 'subiu' ? 'Subiu (volume)' : 'Caiu (volume)', cor: COR.suave };
}

// Três cards: o que melhorou, o que piorou e o que não teve avaliação
function cardsResumo(doc, relatorio) {
    const neutros = relatorio.indicadores.filter(i => i.avaliacao === 'neutra').map(i => i.titulo);
    const cards = [
        { titulo: 'Melhoraram', cor: COR.verde, fundo: '#f0fdf4', itens: relatorio.resumo.melhoraram },
        { titulo: 'Pioraram', cor: COR.vermelho, fundo: '#fef2f2', itens: relatorio.resumo.pioraram },
        { titulo: 'Sem avaliação', cor: COR.suave, fundo: '#f8fafc', itens: neutros }
    ];
    const largura = (LARGURA - 20) / 3;
    const altura = 46 + 12 * Math.max(1, ...cards.map(c => c.itens.length));
    const y = doc.y;

    cards.forEach((card, i) => {
        const x = MARGEM + i * (largura + 10);
        cartao(doc, x, y, largura, altura, card.fundo);
        doc.rect(x, y + 8, 4, altura - 16).fill(card.cor);
        doc.font('Helvetica').fontSize(8).fillColor(COR.suave).text(card.titulo, x + 14, y + 10);
        doc.font('Helvetica-Bold').fontSize(18).fillColor(card.cor).text(String(card.itens.length), x + 14, y + 21);
        doc.font('Helvetica').fontSize(7.5).fillColor(COR.texto)
            .text(card.itens.length ? card.itens.join('\n') : 'Nenhum indicador', x + 14, y + 44, { width: largura - 22 });
    });
    doc.y = y + altura + 6;
}

function tabelaIndicadores(doc, relatorio) {
    tituloSecao(doc, 'Indicadores');
    tabela(doc, [
        { titulo: 'Indicador', largura: 160 },
        { titulo: relatorio.atual.rotulo, largura: 70, alinhar: 'right' },
        { titulo: relatorio.anterior.rotulo, largura: 75, alinhar: 'right' },
        { titulo: 'Diferença', largura: 65, alinhar: 'right' },
        { titulo: 'Variação', largura: 60, alinhar: 'right' },
        { titulo: 'Avaliação', largura: 85 }
    ], relatorio.indicadores.map(i => [
        i.titulo,
        { texto: formatarValor(i.atual, i.unidade), negrito: true },
        formatarValor(i.anterior, i.unidade),
        i.diferenca === null ? '—' : formatarValor(comSinal(i.diferenca), i.unidade),
        i.variacao_pct === null ? '—' : `${comSinal(i.variacao_pct)}%`,
        avaliacao(i)
    ]));
}

function tabelaCategorias(doc, relatorio) {
    tituloSecao(doc, 'Ocorrências por categoria');
    tabela(doc, [
        { titulo: 'Categoria', largura: 200 },
        { titulo: relatorio.atual.rotulo, largura: 90, alinhar: 'right' },
        { titulo: relatorio.anterior.rotulo, largura: 90, alinhar: 'right' },
        { titulo: 'Diferença', largura: 65, alinhar: 'right' },
        { titulo: 'Variação', largura: 70, alinhar: 'right' }
    ], relatorio.categorias.map(c => [
        c.categoria,
        { texto: c.atual, negrito: true },
        c.anterior,
        comSinal(c.diferenca),
        c.variacao_pct === null ? '—' : `${comSinal(c.variacao_pct)}%`
    ]));
}

function graficos(doc, relatorio) {
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(13).fillColor(COR.texto).text('Gráficos', MARGEM, MARGEM);

    const series = lista => [
        { nome: relatorio.atual.rotulo, cor: COR.azul, valores: lista.map(i => i.atual ?? 0) },
        { nome: relatorio.anterior.rotulo, cor: COR_ANTERIOR, valores: lista.map(i => i.anterior ?? 0) }
    ];
    const porChave = chave => relatorio.indicadores.find(i => i.indicador === chave);
    const metade = (LARGURA - 12) / 2;
    let y = MARGEM + 24;

    const volume = ['ocorrencias_registradas', 'ocorrencias_resolvidas', 'ocorrencias_canceladas',
        'os_criadas', 'os_concluidas', 'novos_cidadaos'].map(porChave);
    quadroGrafico(doc, MARGEM, y, LARGURA, 200, 'Volume: período atual × anterior', area => graficoBarras(doc, area,
        ['Registradas', 'Resolvidas', 'Canceladas', 'O.S. criadas', 'O.S. concluídas', 'Novos cidadãos'], series(volume)));
    y += 212;

    const prazo = porChave('percentual_no_prazo');
    const tempo = porChave('tempo_medio_resolucao_horas');
    quadroGrafico(doc, MARGEM, y, metade, 170, 'Resolvidas dentro do prazo (%)', area =>
        graficoBarras(doc, area, ['% no prazo'], series([prazo])));
    quadroGrafico(doc, MARGEM + metade + 12, y, metade, 170, 'Tempo médio de resolução (horas)', area =>
        graficoBarras(doc, area, ['Horas'], series([tempo])));
    y += 182;

    quadroGrafico(doc, MARGEM, y, LARGURA, 200, 'Ocorrências por categoria', area => graficoBarras(doc, area,
        relatorio.categorias.map(c => c.categoria), series(relatorio.categorias)));
}

function gerarPdfComparativo(relatorio) {
    const tipo = relatorio.periodo === 'mes' ? 'mês a mês' : 'ano a ano';
    return criarPdf('Relatório Comparativo', doc => {
        cabecalho(doc, 'Relatório Comparativo',
            `Arruma Aí · ${relatorio.atual.rotulo} × ${relatorio.anterior.rotulo} (${tipo}) · `
            + `${formatarData(relatorio.atual.inicio)} a ${formatarData(relatorio.atual.fim)}`);
        cardsResumo(doc, relatorio);
        tabelaIndicadores(doc, relatorio);
        tabelaCategorias(doc, relatorio);
        graficos(doc, relatorio);
    });
}

module.exports = { gerarPdfComparativo };
