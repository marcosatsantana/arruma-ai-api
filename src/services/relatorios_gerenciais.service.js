const Repo = require('../repository/relatorios_gerenciais.repository');
const RelatoriosRepository = require('../repository/relatorios.repository');
const UsersRepository = require('../repository/users.repository');

/* =========================================================================
 * Funções de apoio
 * ========================================================================= */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
    'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS_DA_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

const arredondar = (valor, casas = 1) => (valor === null || Number.isNaN(valor) ? null : Number(valor.toFixed(casas)));
const percentual = (parte, total) => (total ? arredondar((parte / total) * 100) : null);
const paraTexto = data => data.toISOString().slice(0, 10); // Date -> 'YYYY-MM-DD'

// Data de hoje no horário de Brasília, como 'YYYY-MM-DD'
function hojeEmBrasilia() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

// Soma dias a uma data 'YYYY-MM-DD'
function somarDias(data, dias) {
    const d = new Date(`${data}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return paraTexto(d);
}

/**
 * Compara dois valores e diz se o indicador melhorou ou piorou.
 * sentido: 'maior_melhor', 'menor_melhor' ou 'neutro'
 */
function comparar(atual, anterior, sentido) {
    const diferenca = atual !== null && anterior !== null ? arredondar(atual - anterior) : null;
    const variacao_pct = anterior ? arredondar(((atual - anterior) / anterior) * 100) : null;

    let tendencia = 'estavel';
    if (diferenca > 0) tendencia = 'subiu';
    if (diferenca < 0) tendencia = 'caiu';

    let avaliacao = 'neutra';
    if (sentido !== 'neutro' && tendencia !== 'estavel') {
        const subiuEhBom = sentido === 'maior_melhor';
        avaliacao = (tendencia === 'subiu') === subiuEhBom ? 'melhorou' : 'piorou';
    }

    return { atual, anterior, diferenca, variacao_pct, tendencia, avaliacao };
}

/* =========================================================================
 * RELATÓRIO 1 — Comparativo mês a mês ou ano a ano
 * ========================================================================= */

// Monta o intervalo [inicio, fim) de um mês ('2026-10') ou de um ano ('2026')
function intervalo(periodo, referencia) {
    if (periodo === 'mes') {
        const [ano, mes] = referencia.split('-').map(Number);
        return {
            referencia,
            rotulo: `${MESES[mes - 1]}/${ano}`,
            inicio: paraTexto(new Date(Date.UTC(ano, mes - 1, 1))),
            fim: paraTexto(new Date(Date.UTC(ano, mes, 1)))
        };
    }
    const ano = Number(referencia);
    return { referencia, rotulo: String(ano), inicio: `${ano}-01-01`, fim: `${ano + 1}-01-01` };
}

// Referência do período anterior: '2026-01' -> '2025-12' | '2026' -> '2025'
function referenciaAnterior(periodo, referencia) {
    if (periodo === 'ano') return String(Number(referencia) - 1);
    const [ano, mes] = referencia.split('-').map(Number);
    return mes === 1 ? `${ano - 1}-12` : `${ano}-${String(mes - 1).padStart(2, '0')}`;
}

// Busca todos os números de um período.
// As consultas rodam uma de cada vez para usar só uma conexão do banco
// (o pooler do Supabase limita o número de conexões simultâneas).
async function numerosDoPeriodo({ inicio, fim }) {
    const ocorrencias = await Repo.indicadoresDoPeriodo(inicio, fim);
    const ordens = await Repo.ordensDoPeriodo(inicio, fim);
    const novosCidadaos = await Repo.novosCidadaos(inicio, fim);
    const categorias = await Repo.porCategoria(inicio, fim);
    return { ocorrencias, ordens, novosCidadaos, categorias };
}

// Lista de indicadores do comparativo: como calcular e qual sentido é o "bom"
const INDICADORES = [
    { chave: 'ocorrencias_registradas', titulo: 'Ocorrências registradas', unidade: 'quantidade', sentido: 'neutro',
        valor: n => n.ocorrencias.registradas },
    { chave: 'ocorrencias_resolvidas', titulo: 'Ocorrências resolvidas', unidade: 'quantidade', sentido: 'maior_melhor',
        valor: n => n.ocorrencias.resolvidas },
    { chave: 'ocorrencias_canceladas', titulo: 'Ocorrências canceladas', unidade: 'quantidade', sentido: 'menor_melhor',
        valor: n => n.ocorrencias.canceladas },
    { chave: 'percentual_no_prazo', titulo: 'Resolvidas dentro do prazo', unidade: 'percentual', sentido: 'maior_melhor',
        valor: n => percentual(n.ocorrencias.resolvidas_no_prazo, n.ocorrencias.resolvidas) },
    { chave: 'tempo_medio_resolucao_horas', titulo: 'Tempo médio de resolução', unidade: 'horas', sentido: 'menor_melhor',
        valor: n => arredondar(n.ocorrencias.tempo_medio_horas) },
    { chave: 'os_criadas', titulo: 'Ordens de serviço criadas', unidade: 'quantidade', sentido: 'neutro',
        valor: n => n.ordens.criadas },
    { chave: 'os_concluidas', titulo: 'Ordens de serviço concluídas', unidade: 'quantidade', sentido: 'maior_melhor',
        valor: n => n.ordens.concluidas },
    { chave: 'novos_cidadaos', titulo: 'Novos cidadãos cadastrados', unidade: 'quantidade', sentido: 'maior_melhor',
        valor: n => n.novosCidadaos }
];

async function gerarComparativo(periodo, referencia) {
    const atual = intervalo(periodo, referencia);
    const anterior = intervalo(periodo, referenciaAnterior(periodo, referencia));

    const numerosAtual = await numerosDoPeriodo(atual);
    const numerosAnterior = await numerosDoPeriodo(anterior);

    const indicadores = INDICADORES.map(ind => ({
        indicador: ind.chave,
        titulo: ind.titulo,
        unidade: ind.unidade,
        sentido: ind.sentido,
        ...comparar(ind.valor(numerosAtual), ind.valor(numerosAnterior), ind.sentido)
    }));

    const categorias = numerosAtual.categorias.map(cat => {
        const antes = numerosAnterior.categorias.find(c => c.categoriaid === cat.categoriaid);
        return {
            categoriaid: cat.categoriaid,
            categoria: cat.categoria,
            ...comparar(cat.total, antes ? antes.total : 0, 'neutro')
        };
    });

    return {
        periodo,
        atual: { referencia: atual.referencia, rotulo: atual.rotulo, inicio: atual.inicio, fim: somarDias(atual.fim, -1) },
        anterior: { referencia: anterior.referencia, rotulo: anterior.rotulo, inicio: anterior.inicio, fim: somarDias(anterior.fim, -1) },
        resumo: {
            melhoraram: indicadores.filter(i => i.avaliacao === 'melhorou').map(i => i.titulo),
            pioraram: indicadores.filter(i => i.avaliacao === 'piorou').map(i => i.titulo)
        },
        indicadores,
        categorias
    };
}

/* =========================================================================
 * RELATÓRIO 2 — Relatório inteligente (índice, destaques automáticos e gráficos)
 * ========================================================================= */

/**
 * Índice de eficiência de 0 a 100, média ponderada de três notas:
 *  - 40% cumprimento de prazo  (resolvidas no prazo / resolvidas)
 *  - 30% capacidade de resposta (resolvidas / registradas no período)
 *  - 30% fila em dia           (100% - atrasadas / em aberto)
 */
function calcularIndice(ocorrencias, situacao) {
    const notaPrazo = percentual(ocorrencias.resolvidas_no_prazo, ocorrencias.resolvidas) ?? 50;
    const notaResposta = ocorrencias.registradas
        ? Math.min(100, percentual(ocorrencias.resolvidas, ocorrencias.registradas))
        : 100;
    const notaFila = situacao.em_aberto ? 100 - percentual(situacao.atrasadas, situacao.em_aberto) : 100;

    const valor = Math.round(notaPrazo * 0.4 + notaResposta * 0.3 + notaFila * 0.3);

    let classificacao = 'Crítico';
    if (valor >= 80) classificacao = 'Ótimo';
    else if (valor >= 60) classificacao = 'Bom';
    else if (valor >= 40) classificacao = 'Atenção';

    return {
        valor,
        classificacao,
        composicao: [
            { criterio: 'Cumprimento de prazo', peso: 40, nota: arredondar(notaPrazo) },
            { criterio: 'Capacidade de resposta', peso: 30, nota: arredondar(notaResposta) },
            { criterio: 'Fila em dia', peso: 30, nota: arredondar(notaFila) }
        ]
    };
}

/*
 * Destaques automáticos. Cada regra olha os dados e devolve um destaque
 * ({ tipo, titulo, mensagem }) ou null quando não há nada a dizer.
 * tipo: 'alerta' (vermelho), 'atencao' (amarelo), 'positivo' (verde) ou 'info' (azul)
 */
const REGRAS = [
    function ocorrenciasAtrasadas({ situacao }) {
        if (!situacao.atrasadas) return null;
        return {
            tipo: 'alerta',
            titulo: `${situacao.atrasadas} ocorrência(s) com prazo vencido`,
            mensagem: `São ${percentual(situacao.atrasadas, situacao.em_aberto)}% das ocorrências em aberto. `
                + `A mais antiga está atrasada há ${situacao.maior_atraso_dias} dia(s).`
        };
    },

    function categoriasSemPrestador({ semPrestador }) {
        if (!semPrestador.length) return null;
        const lista = semPrestador.map(c => `${c.categoria} (${c.em_aberto})`).join(', ');
        return {
            tipo: 'alerta',
            titulo: 'Categorias sem prestador disponível',
            mensagem: `Há ocorrências em aberto sem nenhum prestador ativo classificado para atendê-las: ${lista}.`
        };
    },

    function prazoCumprido({ atual }) {
        const pct = percentual(atual.ocorrencias.resolvidas_no_prazo, atual.ocorrencias.resolvidas);
        if (pct === null) return null;
        if (pct >= 90) {
            return { tipo: 'positivo', titulo: `${pct}% resolvidas dentro do prazo`, mensagem: 'Excelente cumprimento do SLA no período.' };
        }
        if (pct < 70) {
            return { tipo: 'alerta', titulo: `Só ${pct}% resolvidas dentro do prazo`, mensagem: 'O cumprimento do SLA está abaixo de 70%.' };
        }
        return null;
    },

    function tempoDeResolucao({ atual, anterior }) {
        const agora = atual.ocorrencias.tempo_medio_horas;
        const antes = anterior.ocorrencias.tempo_medio_horas;
        if (!agora || !antes) return null;
        const variacao = arredondar(((agora - antes) / antes) * 100);
        if (variacao <= -10) {
            return { tipo: 'positivo', titulo: `Atendimento ${Math.abs(variacao)}% mais rápido`, mensagem: `O tempo médio caiu de ${arredondar(antes)}h para ${arredondar(agora)}h.` };
        }
        if (variacao >= 10) {
            return { tipo: 'atencao', titulo: `Atendimento ${variacao}% mais lento`, mensagem: `O tempo médio subiu de ${arredondar(antes)}h para ${arredondar(agora)}h.` };
        }
        return null;
    },

    function categoriaEmAlta({ categorias, categoriasAnteriores }) {
        const crescimentos = categorias
            .map(c => {
                const antes = (categoriasAnteriores.find(a => a.categoriaid === c.categoriaid) || {}).total || 0;
                return { ...c, antes, crescimento: antes ? ((c.total - antes) / antes) * 100 : null };
            })
            .filter(c => c.total >= 3 && (c.antes === 0 || c.crescimento >= 50))
            .sort((a, b) => b.total - a.total);

        const maior = crescimentos[0];
        if (!maior) return null;
        const comparacao = maior.antes
            ? `subiram ${arredondar(maior.crescimento)}% (de ${maior.antes} para ${maior.total})`
            : `foram ${maior.total}, contra nenhuma no período anterior`;
        return { tipo: 'atencao', titulo: `${maior.categoria} em alta`, mensagem: `As ocorrências de ${maior.categoria} ${comparacao}.` };
    },

    function categoriaPrincipal({ categorias, atual }) {
        const total = atual.ocorrencias.registradas;
        const principal = categorias[0];
        if (!total || !principal || !principal.total) return null;
        const pct = percentual(principal.total, total);
        if (pct < 30) return null;
        return { tipo: 'info', titulo: `${principal.categoria} lidera os registros`, mensagem: `${pct}% das ocorrências do período são de ${principal.categoria}.` };
    },

    function ordensSemPrestador({ situacao }) {
        if (!situacao.os_sem_prestador) return null;
        return {
            tipo: 'atencao',
            titulo: `${situacao.os_sem_prestador} O.S. aguardando prestador`,
            mensagem: 'Use a listagem de prestadores compatíveis para vincular o mais ocioso.'
        };
    },

    function prestadorSobrecarregado({ prestadores }) {
        if (prestadores.length < 2) return null;
        const media = prestadores.reduce((soma, p) => soma + p.os_em_aberto, 0) / prestadores.length;
        const maisOcupado = [...prestadores].sort((a, b) => b.os_em_aberto - a.os_em_aberto)[0];
        if (maisOcupado.os_em_aberto < 3 || maisOcupado.os_em_aberto < media * 2) return null;
        return {
            tipo: 'atencao',
            titulo: `${maisOcupado.nome} está sobrecarregado`,
            mensagem: `Tem ${maisOcupado.os_em_aberto} O.S. em aberto, contra uma média de ${arredondar(media)} por prestador.`
        };
    },

    function prestadorDestaque({ equipe }) {
        const melhor = equipe.prestadores.find(p => p.os_concluidas > 0);
        if (!melhor) return null;
        return {
            tipo: 'positivo',
            titulo: `${melhor.nome} é o destaque da equipe`,
            mensagem: `Concluiu ${melhor.os_concluidas} O.S. no período, o maior número entre os prestadores.`
        };
    },

    function bairroComMaisOcorrencias({ bairros }) {
        const principal = bairros.find(b => b.bairro !== 'Não informado');
        if (!principal) return null;
        return { tipo: 'info', titulo: `${principal.bairro} é o bairro com mais ocorrências`, mensagem: `${principal.total} ocorrência(s) no período.` };
    },

    function diaDePico({ diasDaSemana }) {
        const pico = [...diasDaSemana].sort((a, b) => b.total - a.total)[0];
        if (!pico || !pico.total) return null;
        return { tipo: 'info', titulo: `${pico.dia} é o dia de maior demanda`, mensagem: `${pico.total} ocorrência(s) registradas nesse dia da semana.` };
    }
];

const ORDEM_DOS_TIPOS = { alerta: 0, atencao: 1, positivo: 2, info: 3 };

function gerarDestaques(dados) {
    const destaques = REGRAS
        .map(regra => regra(dados))
        .filter(Boolean)
        .sort((a, b) => ORDEM_DOS_TIPOS[a.tipo] - ORDEM_DOS_TIPOS[b.tipo]);

    if (!destaques.length) {
        destaques.push({ tipo: 'positivo', titulo: 'Nenhum ponto de atenção', mensagem: 'Os indicadores do período estão dentro do esperado.' });
    }
    return destaques;
}

async function gerarRelatorioInteligente(dias) {
    // Período atual: os últimos "dias" até hoje. Período anterior: os "dias" antes dele.
    const fim = somarDias(hojeEmBrasilia(), 1);
    const inicio = somarDias(fim, -dias);
    const inicioAnterior = somarDias(inicio, -dias);

    // Uma consulta de cada vez (uma conexão só), como em numerosDoPeriodo()
    const ocorrencias = await Repo.indicadoresDoPeriodo(inicio, fim);
    const ocorrenciasAnteriores = await Repo.indicadoresDoPeriodo(inicioAnterior, inicio);
    const ordens = await Repo.ordensDoPeriodo(inicio, fim);
    const situacao = await Repo.situacaoAtual();
    const categorias = await Repo.porCategoria(inicio, fim);
    const categoriasAnteriores = await Repo.porCategoria(inicioAnterior, inicio);
    const porDia = await Repo.porDia(inicio, fim);
    const bairros = await Repo.porBairro(inicio, fim);
    const semana = await Repo.porDiaDaSemana(inicio, fim);
    const status = await Repo.porStatus(inicio, fim);
    const semPrestador = await Repo.categoriasSemPrestador();
    const prestadores = await RelatoriosRepository.cargaPrestadores({});
    const membros = await Repo.equipeDoPeriodo(inicio, fim);

    // Equipe que atuou: separa administradores e prestadores (com as categorias que atendem)
    const equipe = {
        administradores: membros.filter(m => m.tipo === 'admin')
            .map(({ usuarioid, nome, cargo, ocorrencias_validadas }) => ({ usuarioid, nome, cargo, ocorrencias_validadas })),
        prestadores: (await UsersRepository.attachCategorias(membros.filter(m => m.tipo === 'prestador')))
            .map(({ ocorrencias_validadas, tipo, ...prestador }) => ({
                ...prestador,
                categorias: prestador.categorias.map(c => c.nome)
            }))
    };

    const diasDaSemana = DIAS_DA_SEMANA.map((dia, i) => ({
        dia,
        total: (semana.find(s => s.dia_semana === i + 1) || {}).total || 0
    }));

    const destaques = gerarDestaques({
        atual: { ocorrencias },
        anterior: { ocorrencias: ocorrenciasAnteriores },
        situacao, categorias, categoriasAnteriores, semPrestador, prestadores, bairros, diasDaSemana, equipe
    });

    return {
        periodo: { dias, inicio, fim: somarDias(fim, -1) },
        indice_eficiencia: calcularIndice(ocorrencias, situacao),
        resumo: {
            ocorrencias_registradas: ocorrencias.registradas,
            ocorrencias_resolvidas: ocorrencias.resolvidas,
            percentual_no_prazo: percentual(ocorrencias.resolvidas_no_prazo, ocorrencias.resolvidas),
            tempo_medio_resolucao_horas: arredondar(ocorrencias.tempo_medio_horas),
            os_criadas: ordens.criadas,
            os_concluidas: ordens.concluidas,
            em_aberto_agora: situacao.em_aberto,
            atrasadas_agora: situacao.atrasadas,
            os_sem_prestador: situacao.os_sem_prestador
        },
        destaques,
        equipe,
        graficos: {
            evolucao_diaria: porDia,
            por_categoria: categorias.map(c => ({ categoria: c.categoria, total: c.total })),
            por_status: status,
            top_bairros: bairros,
            por_dia_da_semana: diasDaSemana,
            carga_prestadores: prestadores.map(p => ({ nome: p.nome, os_em_aberto: p.os_em_aberto, os_concluidas: p.os_concluidas }))
        }
    };
}

module.exports = {
    gerarComparativo,
    gerarRelatorioInteligente,
    hojeEmBrasilia
};
