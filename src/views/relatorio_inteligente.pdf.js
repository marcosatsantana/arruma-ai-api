/*
 * PDF do relatório inteligente.
 * Recebe o mesmo objeto que o endpoint devolve em JSON e devolve um Buffer.
 * Os blocos visuais (cards, tabela, gráficos...) estão em pdf.componentes.js.
 */
const {
    MARGEM, LARGURA, COR,
    formatarData, valorOuTraco, garantirEspaco,
    cabecalho, tituloSecao, cartao, tabela,
    graficoBarras, graficoBarrasHorizontais, graficoLinha, graficoRosca, medidor, quadroGrafico,
    criarPdf
} = require('./pdf.componentes');

const CORES_INDICE = { 'Ótimo': COR.verde, 'Bom': COR.azul, 'Atenção': COR.laranja, 'Crítico': COR.vermelho };
const ESTILO_DESTAQUE = {
    alerta: { cor: COR.vermelho, fundo: '#fef2f2', rotulo: 'ALERTA' },
    atencao: { cor: COR.laranja, fundo: '#fffbeb', rotulo: 'ATENÇÃO' },
    positivo: { cor: COR.verde, fundo: '#f0fdf4', rotulo: 'POSITIVO' },
    info: { cor: COR.azul, fundo: '#eff6ff', rotulo: 'INFORMAÇÃO' }
};

function indicadores(doc, resumo) {
    const cards = [
        ['Ocorrências registradas', valorOuTraco(resumo.ocorrencias_registradas), 'no período'],
        ['Resolvidas', valorOuTraco(resumo.ocorrencias_resolvidas), 'no período'],
        ['Dentro do prazo', valorOuTraco(resumo.percentual_no_prazo, '%'), 'das resolvidas'],
        ['Tempo médio', valorOuTraco(resumo.tempo_medio_resolucao_horas, 'h'), 'até a resolução'],
        ['Em aberto agora', valorOuTraco(resumo.em_aberto_agora), `${valorOuTraco(resumo.atrasadas_agora)} atrasada(s)`],
        ['O.S. sem prestador', valorOuTraco(resumo.os_sem_prestador), 'aguardando vínculo']
    ];
    const largura = (LARGURA - 20) / 3;
    const altura = 58;
    const topo = doc.y;

    cards.forEach(([titulo, valor, detalhe], i) => {
        const x = MARGEM + (i % 3) * (largura + 10);
        const y = topo + Math.floor(i / 3) * (altura + 10);
        cartao(doc, x, y, largura, altura);
        doc.font('Helvetica').fontSize(8).fillColor(COR.suave).text(titulo, x + 12, y + 9);
        doc.font('Helvetica-Bold').fontSize(18).fillColor(COR.texto).text(valor, x + 12, y + 21);
        doc.font('Helvetica').fontSize(7).fillColor(COR.claro).text(detalhe, x + 12, y + 43);
    });
    doc.y = topo + 2 * (altura + 10);
}

function indiceEficiencia(doc, indice) {
    tituloSecao(doc, 'Índice de eficiência');
    const y = doc.y;
    const cor = CORES_INDICE[indice.classificacao];
    cartao(doc, MARGEM, y, LARGURA, 118);

    // medidor à esquerda
    medidor(doc, MARGEM + 95, y + 88, 58, indice.valor, cor);
    doc.roundedRect(MARGEM + 60, y + 96, 70, 16, 8).fill(cor);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff').text(indice.classificacao, MARGEM + 60, y + 100, { width: 70, align: 'center' });

    // composição da nota à direita, com barras de progresso
    const x = MARGEM + 200;
    const largura = LARGURA - 220;
    doc.font('Helvetica').fontSize(8).fillColor(COR.suave).text('Média ponderada de três notas (0 a 100):', x, y + 14);
    indice.composicao.forEach((item, i) => {
        const linha = y + 34 + i * 26;
        const nota = item.nota ?? 0;
        doc.font('Helvetica').fontSize(9).fillColor(COR.texto).text(`${item.criterio} (peso ${item.peso}%)`, x, linha);
        doc.font('Helvetica-Bold').text(valorOuTraco(item.nota), x, linha, { width: largura, align: 'right' });
        doc.roundedRect(x, linha + 12, largura, 6, 3).fill(COR.borda);
        if (nota > 0) doc.roundedRect(x, linha + 12, (largura * nota) / 100, 6, 3).fill(cor);
    });
    doc.y = y + 128;
}

function destaques(doc, lista) {
    tituloSecao(doc, 'Destaques automáticos');
    lista.forEach(item => {
        const estilo = ESTILO_DESTAQUE[item.tipo];
        const larguraTexto = LARGURA - 28;
        doc.font('Helvetica').fontSize(9);
        const altura = 30 + doc.heightOfString(item.mensagem, { width: larguraTexto });

        garantirEspaco(doc, altura + 6);
        const y = doc.y;
        doc.rect(MARGEM, y, LARGURA, altura).fill(estilo.fundo);
        doc.rect(MARGEM, y, 4, altura).fill(estilo.cor);
        doc.font('Helvetica-Bold').fontSize(7).fillColor(estilo.cor).text(estilo.rotulo, MARGEM + 14, y + 7);
        doc.font('Helvetica-Bold').fontSize(10).fillColor(COR.texto).text(item.titulo, MARGEM + 14, y + 16, { width: larguraTexto });
        doc.font('Helvetica').fontSize(9).fillColor('#334155').text(item.mensagem, MARGEM + 14, y + 29, { width: larguraTexto });
        doc.y = y + altura + 6;
    });
}

function equipe(doc, dados) {
    tituloSecao(doc, 'Equipe que atuou nos casos');

    doc.font('Helvetica-Bold').fontSize(9).fillColor(COR.suave).text('PRESTADORES DE SERVIÇO', MARGEM, doc.y);
    doc.moveDown(0.3);
    tabela(doc, [
        { titulo: 'Prestador', largura: 115 }, { titulo: 'Atua em', largura: 130 }, { titulo: 'Recebidas', largura: 60 },
        { titulo: 'Concluídas', largura: 65 }, { titulo: 'Em aberto', largura: 65 }, { titulo: 'Tempo médio', largura: 80 }
    ], dados.prestadores.map(p => [
        p.nome, p.categorias.join(', ') || '—', p.os_recebidas, p.os_concluidas, p.os_em_aberto, valorOuTraco(p.tempo_medio_horas, 'h')
    ]), 'Nenhum prestador recebeu ou concluiu O.S. no período.');

    doc.font('Helvetica-Bold').fontSize(9).fillColor(COR.suave).text('ADMINISTRAÇÃO', MARGEM, doc.y);
    doc.moveDown(0.3);
    tabela(doc, [
        { titulo: 'Administrador', largura: 200 }, { titulo: 'Cargo', largura: 170 }, { titulo: 'Ocorrências validadas', largura: 145 }
    ], dados.administradores.map(a => [a.nome, a.cargo || '—', a.ocorrencias_validadas]),
    'Nenhuma ocorrência foi validada no período.');
}

function graficos(doc, dados) {
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(13).fillColor(COR.texto).text('Gráficos', MARGEM, MARGEM);
    const metade = (LARGURA - 12) / 2;
    let y = MARGEM + 24;

    quadroGrafico(doc, MARGEM, y, LARGURA, 170, 'Abertas × resolvidas por dia', area => graficoLinha(doc, area,
        dados.evolucao_diaria.map(d => `${d.data.slice(8, 10)}/${d.data.slice(5, 7)}`), [
            { nome: 'Abertas', cor: COR.azul, valores: dados.evolucao_diaria.map(d => d.abertas) },
            { nome: 'Resolvidas', cor: COR.verde, valores: dados.evolucao_diaria.map(d => d.resolvidas) }
        ]));
    y += 182;

    quadroGrafico(doc, MARGEM, y, metade, 160, 'Ocorrências por categoria', area => graficoRosca(doc,
        { ...area, x: area.x - 22, w: area.w + 30 },
        dados.por_categoria.map(c => c.categoria), dados.por_categoria.map(c => c.total)));
    quadroGrafico(doc, MARGEM + metade + 12, y, metade, 160, 'Situação das ocorrências do período', area => graficoRosca(doc,
        { ...area, x: area.x - 22, w: area.w + 30 },
        dados.por_status.map(s => s.status), dados.por_status.map(s => s.total)));
    y += 172;

    quadroGrafico(doc, MARGEM, y, metade, 160, 'Demanda por dia da semana', area => graficoBarras(doc, area,
        dados.por_dia_da_semana.map(d => d.dia.slice(0, 3)),
        [{ nome: 'Ocorrências', cor: COR.ciano, valores: dados.por_dia_da_semana.map(d => d.total) }]));
    quadroGrafico(doc, MARGEM + metade + 12, y, metade, 160, 'Bairros com mais ocorrências', area => graficoBarrasHorizontais(doc,
        { ...area, x: area.x - 22, w: area.w + 22 },
        dados.top_bairros.map(b => b.bairro), dados.top_bairros.map(b => b.total), COR.roxo));
    y += 172;

    quadroGrafico(doc, MARGEM, y, LARGURA, 170, 'Carga dos prestadores', area => graficoBarras(doc, area,
        dados.carga_prestadores.map(p => p.nome), [
            { nome: 'O.S. em aberto', cor: COR.laranja, valores: dados.carga_prestadores.map(p => p.os_em_aberto) },
            { nome: 'O.S. concluídas', cor: COR.verde, valores: dados.carga_prestadores.map(p => p.os_concluidas) }
        ]));
}

function gerarPdf(relatorio) {
    const { periodo } = relatorio;
    return criarPdf('Relatório Inteligente', doc => {
        cabecalho(doc, 'Relatório Inteligente',
            `Arruma Aí · últimos ${periodo.dias} dias (${formatarData(periodo.inicio)} a ${formatarData(periodo.fim)})`);
        indicadores(doc, relatorio.resumo);
        indiceEficiencia(doc, relatorio.indice_eficiencia);
        destaques(doc, relatorio.destaques);
        equipe(doc, relatorio.equipe);
        graficos(doc, relatorio.graficos);
    });
}

module.exports = { gerarPdf };
