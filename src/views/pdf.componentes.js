/*
 * Peças reutilizáveis para montar os PDFs dos relatórios com PDFKit (sem navegador).
 *
 *   - criarPdf(): cria o documento, chama a função que desenha o conteúdo e devolve um Buffer
 *   - cabecalho(), tituloSecao(), cartao(), tabela(): blocos de layout
 *   - graficoBarras(), graficoBarrasHorizontais(), graficoLinha(), graficoRosca(), medidor(): gráficos
 */
const PDFDocument = require('pdfkit');

/* Configuração ----------------------------------------------------------- */

const MARGEM = 40;
const LARGURA = 595 - MARGEM * 2; // A4 = 595 x 842 pontos
const COR = {
    texto: '#0f172a', suave: '#64748b', claro: '#94a3b8', borda: '#e2e8f0', fundo: '#f8fafc',
    azul: '#2563eb', verde: '#16a34a', laranja: '#d97706', vermelho: '#dc2626', roxo: '#7c3aed', ciano: '#0891b2'
};
const PALETA = [COR.azul, COR.verde, COR.laranja, COR.vermelho, COR.roxo, COR.ciano, '#db2777', '#65a30d'];

/* Utilitários ------------------------------------------------------------ */

const formatarData = data => data.split('-').reverse().join('/');
const valorOuTraco = (valor, sufixo = '') => (valor === null || valor === undefined ? '—' : `${valor}${sufixo}`);

// Começa uma nova página se não couber "altura" pontos na página atual
function garantirEspaco(doc, altura) {
    if (doc.y + altura > doc.page.height - MARGEM - 20) {
        doc.addPage();
    }
}

// Faixa colorida no topo da primeira página
function cabecalho(doc, titulo, subtitulo) {
    const fundo = doc.linearGradient(0, 0, doc.page.width, 0).stop(0, '#0f766e').stop(1, '#1d4ed8');
    doc.rect(0, 0, doc.page.width, 92).fill(fundo);
    doc.font('Helvetica-Bold').fontSize(22).fillColor('#ffffff').text(titulo, MARGEM, 28);
    doc.font('Helvetica').fontSize(10).fillColor('#e0f2fe').text(subtitulo, MARGEM, 58);
    doc.y = 110;
}

function tituloSecao(doc, texto) {
    garantirEspaco(doc, 40);
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(COR.texto).text(texto, MARGEM, doc.y);
    doc.moveDown(0.4);
}

// Retângulo arredondado com borda clara (fundo de cards e gráficos)
function cartao(doc, x, y, w, h, fundo = '#ffffff') {
    doc.roundedRect(x, y, w, h, 8).lineWidth(0.8).fillAndStroke(fundo, COR.borda);
}

/**
 * Tabela simples.
 * colunas = [{ titulo, largura, alinhar? }]
 * linhas  = [[valor, ...]] — um valor pode ser { texto, cor } para colorir a célula
 */
function tabela(doc, colunas, linhas, vazio = 'Sem dados no período.') {
    if (!linhas.length) {
        doc.font('Helvetica').fontSize(9).fillColor(COR.claro).text(vazio, MARGEM, doc.y);
        doc.y += 14;
        return;
    }
    const desenharLinha = (valores, y, cabecalhoTabela, fundo) => {
        if (fundo) doc.rect(MARGEM, y, LARGURA, 18).fill(fundo);
        let x = MARGEM;
        valores.forEach((valor, i) => {
            const celula = typeof valor === 'object' && valor !== null ? valor : { texto: valor };
            doc.font(cabecalhoTabela || celula.negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
                .fillColor(cabecalhoTabela ? COR.suave : (celula.cor || COR.texto))
                .text(String(celula.texto), x + 6, y + 5,
                    { width: colunas[i].largura - 12, height: 10, ellipsis: true, align: colunas[i].alinhar || 'left' });
            x += colunas[i].largura;
        });
    };

    // doc.text() move o cursor, então guardamos o "y" de cada linha antes de escrever
    garantirEspaco(doc, 40);
    let y = doc.y;
    desenharLinha(colunas.map(c => c.titulo), y, true, '#f1f5f9');
    doc.y = y + 18;
    linhas.forEach((valores, i) => {
        garantirEspaco(doc, 18);
        y = doc.y;
        desenharLinha(valores, y, false, i % 2 ? COR.fundo : null);
        doc.y = y + 18;
    });
    doc.y += 14;
}

/* Gráficos --------------------------------------------------------------- */

// Calcula um teto "redondo" para o eixo Y e o passo entre as linhas de grade
function escala(valores, divisoes = 4) {
    const maior = Math.max(1, ...valores);
    const passo = Math.ceil(maior / divisoes);
    return { teto: passo * divisoes, passo };
}

// Linhas de grade horizontais com os valores do eixo Y
function grade(doc, area, { teto, passo }) {
    doc.font('Helvetica').fontSize(7).fillColor(COR.claro);
    for (let valor = 0; valor <= teto; valor += passo) {
        const y = area.y + area.h - (valor / teto) * area.h;
        doc.moveTo(area.x, y).lineTo(area.x + area.w, y).lineWidth(0.5).stroke(COR.borda);
        doc.text(String(valor), area.x - 22, y - 3, { width: 18, align: 'right' });
    }
}

function legenda(doc, x, y, series) {
    let posicao = x;
    series.forEach(serie => {
        doc.rect(posicao, y + 1, 8, 8).fill(serie.cor);
        doc.font('Helvetica').fontSize(8).fillColor(COR.suave).text(serie.nome, posicao + 11, y);
        posicao += 16 + doc.widthOfString(serie.nome);
    });
}

/**
 * Barras verticais. "series" é uma lista: [{ nome, cor, valores: [...] }]
 * Com mais de uma série, as barras ficam lado a lado (agrupadas).
 */
function graficoBarras(doc, area, rotulos, series) {
    const eixo = escala(series.flatMap(s => s.valores));
    grade(doc, area, eixo);

    const larguraGrupo = area.w / rotulos.length;
    const larguraBarra = Math.min(28, (larguraGrupo * 0.7) / series.length);

    rotulos.forEach((rotulo, i) => {
        const inicioGrupo = area.x + i * larguraGrupo + (larguraGrupo - larguraBarra * series.length) / 2;
        series.forEach((serie, s) => {
            const altura = (serie.valores[i] / eixo.teto) * area.h;
            if (altura > 0) {
                doc.rect(inicioGrupo + s * larguraBarra, area.y + area.h - altura, larguraBarra - 2, altura).fill(serie.cor);
            }
        });
        doc.font('Helvetica').fontSize(7).fillColor(COR.suave)
            .text(rotulo, area.x + i * larguraGrupo, area.y + area.h + 4, { width: larguraGrupo, align: 'center', height: 18, ellipsis: true });
    });

    legenda(doc, area.x, area.y - 14, series.length > 1 ? series : []);
}

// Barras horizontais (bom para nomes longos, como bairros)
function graficoBarrasHorizontais(doc, area, rotulos, valores, cor) {
    const maior = Math.max(1, ...valores);
    const alturaLinha = area.h / Math.max(rotulos.length, 1);
    const larguraRotulo = 80;

    rotulos.forEach((rotulo, i) => {
        const y = area.y + i * alturaLinha + alturaLinha * 0.2;
        const altura = alturaLinha * 0.6;
        const largura = (valores[i] / maior) * (area.w - larguraRotulo - 24);
        doc.font('Helvetica').fontSize(8).fillColor(COR.suave)
            .text(rotulo, area.x, y + altura / 2 - 4, { width: larguraRotulo - 6, height: 10, ellipsis: true });
        doc.rect(area.x + larguraRotulo, y, Math.max(largura, 1), altura).fill(cor);
        doc.fillColor(COR.texto).text(String(valores[i]), area.x + larguraRotulo + largura + 4, y + altura / 2 - 4);
    });
}

// Gráfico de linhas com área preenchida. "series": [{ nome, cor, valores }]
function graficoLinha(doc, area, rotulos, series) {
    const eixo = escala(series.flatMap(s => s.valores));
    grade(doc, area, eixo);

    const passoX = area.w / Math.max(rotulos.length - 1, 1);
    const ponto = (valor, i) => [area.x + i * passoX, area.y + area.h - (valor / eixo.teto) * area.h];

    series.forEach(serie => {
        // área preenchida (transparente)
        doc.save().fillOpacity(0.12);
        doc.moveTo(area.x, area.y + area.h);
        serie.valores.forEach((v, i) => doc.lineTo(...ponto(v, i)));
        doc.lineTo(area.x + (serie.valores.length - 1) * passoX, area.y + area.h).fill(serie.cor);
        doc.restore();
        // linha
        serie.valores.forEach((v, i) => (i === 0 ? doc.moveTo(...ponto(v, i)) : doc.lineTo(...ponto(v, i))));
        doc.lineWidth(1.5).stroke(serie.cor);
    });

    // no máximo ~8 rótulos no eixo X para não sobrepor
    const intervalo = Math.ceil(rotulos.length / 8);
    doc.font('Helvetica').fontSize(7).fillColor(COR.suave);
    rotulos.forEach((rotulo, i) => {
        if (i % intervalo === 0) doc.text(rotulo, area.x + i * passoX - 15, area.y + area.h + 4, { width: 30, align: 'center' });
    });

    legenda(doc, area.x, area.y - 14, series);
}

// Fatia de pizza como caminho SVG (ângulos em radianos, 0 = direita, sentido horário)
function fatia(cx, cy, r, inicio, fim) {
    const x1 = cx + r * Math.cos(inicio);
    const y1 = cy + r * Math.sin(inicio);
    const x2 = cx + r * Math.cos(fim);
    const y2 = cy + r * Math.sin(fim);
    const arcoGrande = fim - inicio > Math.PI ? 1 : 0;
    return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${arcoGrande} 1 ${x2} ${y2} Z`;
}

// Gráfico de rosca com legenda à direita
function graficoRosca(doc, area, rotulos, valores) {
    const total = valores.reduce((a, b) => a + b, 0);
    const r = Math.min(area.h, area.w * 0.45) / 2;
    const cx = area.x + r + 4;
    const cy = area.y + area.h / 2;

    if (!total) {
        doc.circle(cx, cy, r).fill(COR.borda);
    } else {
        let angulo = -Math.PI / 2; // começa no topo
        valores.forEach((valor, i) => {
            if (!valor) return;
            const fim = angulo + (valor / total) * Math.PI * 2;
            if (valor === total) doc.circle(cx, cy, r).fill(PALETA[i % PALETA.length]);
            else doc.path(fatia(cx, cy, r, angulo, fim)).fill(PALETA[i % PALETA.length]);
            angulo = fim;
        });
    }
    doc.circle(cx, cy, r * 0.55).fill('#ffffff'); // "furo" da rosca
    doc.font('Helvetica-Bold').fontSize(14).fillColor(COR.texto).text(String(total), cx - 25, cy - 7, { width: 50, align: 'center' });

    // legenda com percentuais
    const xLegenda = cx + r + 14;
    rotulos.forEach((rotulo, i) => {
        const y = area.y + 8 + i * 15;
        const pct = total ? Math.round((valores[i] / total) * 100) : 0;
        doc.rect(xLegenda, y + 1, 8, 8).fill(PALETA[i % PALETA.length]);
        doc.font('Helvetica').fontSize(8).fillColor(COR.texto)
            .text(`${rotulo} (${valores[i]} · ${pct}%)`, xLegenda + 12, y, { width: area.x + area.w - xLegenda - 12, height: 10, ellipsis: true });
    });
}

// Medidor em meia-lua (0 a 100)
function medidor(doc, cx, cy, r, valor, cor) {
    const ponto = angulo => `${cx + r * Math.cos(angulo)} ${cy + r * Math.sin(angulo)}`;
    const arco = (de, ate) => `M ${ponto(de)} A ${r} ${r} 0 0 1 ${ponto(ate)}`;

    doc.path(arco(Math.PI, 2 * Math.PI)).lineWidth(16).lineCap('butt').stroke(COR.borda);
    if (valor > 0) doc.path(arco(Math.PI, Math.PI + (Math.min(valor, 100) / 100) * Math.PI)).lineWidth(16).stroke(cor);
    doc.font('Helvetica-Bold').fontSize(26).fillColor(COR.texto).text(String(valor), cx - 40, cy - 28, { width: 80, align: 'center' });
}

// Desenha um card com título e entrega a área interna para o gráfico
function quadroGrafico(doc, x, y, w, h, titulo, desenhar) {
    cartao(doc, x, y, w, h);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(COR.texto).text(titulo, x + 12, y + 10);
    desenhar({ x: x + 34, y: y + 46, w: w - 50, h: h - 74 });
}

/* Documento -------------------------------------------------------------- */

// Numeração "Página X de Y" e data de geração no rodapé de todas as páginas
function rodape(doc) {
    const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
        doc.switchToPage(i);
        doc.page.margins.bottom = 0; // permite escrever abaixo da margem sem criar página nova
        doc.font('Helvetica').fontSize(7).fillColor(COR.claro)
            .text(`Gerado em ${geradoEm} · Arruma Aí`, MARGEM, doc.page.height - 28)
            .text(`Página ${i + 1} de ${count}`, MARGEM, doc.page.height - 28, { width: LARGURA, align: 'right' });
    }
}

/**
 * Cria um PDF A4, executa "desenhar(doc)" para montar o conteúdo e devolve um Buffer.
 */
function criarPdf(titulo, desenhar) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            margin: MARGEM,
            bufferPages: true, // necessário para escrever o rodapé no final
            info: { Title: `${titulo} - Arruma Aí`, Author: 'Arruma Aí' }
        });

        const partes = [];
        doc.on('data', parte => partes.push(parte));
        doc.on('end', () => resolve(Buffer.concat(partes)));
        doc.on('error', reject);

        desenhar(doc);
        rodape(doc);
        doc.end();
    });
}

module.exports = {
    MARGEM, LARGURA, COR, PALETA,
    formatarData, valorOuTraco, garantirEspaco,
    cabecalho, tituloSecao, cartao, tabela,
    graficoBarras, graficoBarrasHorizontais, graficoLinha, graficoRosca, medidor, quadroGrafico,
    criarPdf
};
