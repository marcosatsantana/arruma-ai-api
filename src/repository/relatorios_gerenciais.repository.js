const knex = require('../database');

/*
 * Consultas dos relatórios gerenciais (comparativo e inteligente).
 *
 * Todas as datas são convertidas para o horário de Brasília, e os períodos
 * são recebidos como texto 'YYYY-MM-DD':  inicio <= data < fim
 */
const TZ = 'America/Sao_Paulo';

// Ocorrências com os campos já prontos para os relatórios.
// As datas da tabela "problema" são gravadas em UTC (timestamp sem fuso).
// O prazo é o prazo_atendimento ou, se vazio, a abertura + horas da prioridade.
const OCORRENCIAS = `
    SELECT
        p.problemaid,
        p.statusid,
        s.nome AS status,
        c.categoriaid,
        c.nome AS categoria,
        COALESCE(NULLIF(p.bairro, ''), NULLIF(l.bairro, ''), 'Não informado') AS bairro,
        p.data_criacao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' AS criada_em,
        p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' AS resolvida_em,
        COALESCE(p.prazo_atendimento, p.data_criacao + make_interval(hours => pr.prazo_horas))
            AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' AS prazo
    FROM problema p
    INNER JOIN status s ON s.statusid = p.statusid
    INNER JOIN categoria c ON c.categoriaid = p.categoriaid
    INNER JOIN prioridade pr ON pr.prioridadeid = p.prioridadeid
    INNER JOIN localizacao l ON l.localizacaoid = p.localizacaoid
`;

// Ocorrência ainda em aberto: não foi resolvida (3) nem cancelada (6)
const EM_ABERTO = 'o.statusid NOT IN (3, 6) AND o.resolvida_em IS NULL';

const numero = valor => (valor === null || valor === undefined ? null : Number(valor));

class RelatoriosGerenciaisRepository {
    // Indicadores de ocorrências de um período
    async indicadoresDoPeriodo(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT
                COUNT(*) FILTER (WHERE o.criada_em >= :inicio AND o.criada_em < :fim) AS registradas,
                COUNT(*) FILTER (WHERE o.statusid = 6 AND o.criada_em >= :inicio AND o.criada_em < :fim) AS canceladas,
                COUNT(*) FILTER (WHERE o.statusid <> 6 AND o.resolvida_em >= :inicio AND o.resolvida_em < :fim) AS resolvidas,
                COUNT(*) FILTER (
                    WHERE o.statusid <> 6 AND o.resolvida_em >= :inicio AND o.resolvida_em < :fim AND o.resolvida_em <= o.prazo
                ) AS resolvidas_no_prazo,
                AVG(EXTRACT(EPOCH FROM o.resolvida_em - o.criada_em) / 3600) FILTER (
                    WHERE o.statusid <> 6 AND o.resolvida_em >= :inicio AND o.resolvida_em < :fim
                ) AS tempo_medio_horas
            FROM ocorrencias o
        `, { inicio, fim });

        const r = rows[0];
        return {
            registradas: numero(r.registradas),
            canceladas: numero(r.canceladas),
            resolvidas: numero(r.resolvidas),
            resolvidas_no_prazo: numero(r.resolvidas_no_prazo),
            tempo_medio_horas: numero(r.tempo_medio_horas)
        };
    }

    // O.S. criadas e concluídas no período
    async ordensDoPeriodo(inicio, fim) {
        const { rows } = await knex.raw(`
            SELECT
                COUNT(*) FILTER (
                    WHERE os.data_criacao AT TIME ZONE '${TZ}' >= :inicio AND os.data_criacao AT TIME ZONE '${TZ}' < :fim
                ) AS criadas,
                COUNT(*) FILTER (
                    WHERE os.status_inicial = 'Concluída'
                      AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' >= :inicio
                      AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' < :fim
                ) AS concluidas
            FROM ordemservico os
            INNER JOIN problema p ON p.problemaid = os.problemaid
        `, { inicio, fim });

        return { criadas: numero(rows[0].criadas), concluidas: numero(rows[0].concluidas) };
    }

    // Cidadãos que criaram conta no período
    async novosCidadaos(inicio, fim) {
        const { rows } = await knex.raw(`
            SELECT COUNT(*) AS total
            FROM usuario
            WHERE tipo = 'cidadao'
              AND data_criacao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' >= :inicio
              AND data_criacao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' < :fim
        `, { inicio, fim });

        return numero(rows[0].total);
    }

    // Ocorrências registradas no período, por categoria (inclui categorias zeradas)
    async porCategoria(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT c.categoriaid, c.nome AS categoria, COUNT(o.problemaid) AS total
            FROM categoria c
            LEFT JOIN ocorrencias o
                   ON o.categoriaid = c.categoriaid AND o.criada_em >= :inicio AND o.criada_em < :fim
            GROUP BY c.categoriaid, c.nome
            ORDER BY total DESC, c.nome
        `, { inicio, fim });

        return rows.map(r => ({ categoriaid: r.categoriaid, categoria: r.categoria, total: numero(r.total) }));
    }

    // Ocorrências abertas e resolvidas em cada dia do período
    async porDia(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS}),
            dias AS (
                SELECT generate_series(
                    CAST(:inicio AS timestamp),
                    CAST(:fim AS timestamp) - interval '1 day',
                    interval '1 day'
                ) AS dia
            )
            SELECT
                to_char(d.dia, 'YYYY-MM-DD') AS data,
                (SELECT COUNT(*) FROM ocorrencias o
                  WHERE o.criada_em >= d.dia AND o.criada_em < d.dia + interval '1 day') AS abertas,
                (SELECT COUNT(*) FROM ocorrencias o
                  WHERE o.statusid <> 6 AND o.resolvida_em >= d.dia AND o.resolvida_em < d.dia + interval '1 day') AS resolvidas
            FROM dias d
            ORDER BY d.dia
        `, { inicio, fim });

        return rows.map(r => ({ data: r.data, abertas: numero(r.abertas), resolvidas: numero(r.resolvidas) }));
    }

    // Os 5 bairros com mais ocorrências no período
    async porBairro(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT o.bairro, COUNT(*) AS total
            FROM ocorrencias o
            WHERE o.criada_em >= :inicio AND o.criada_em < :fim
            GROUP BY o.bairro
            ORDER BY total DESC, o.bairro
            LIMIT 5
        `, { inicio, fim });

        return rows.map(r => ({ bairro: r.bairro, total: numero(r.total) }));
    }

    // Ocorrências por dia da semana (1 = segunda ... 7 = domingo)
    async porDiaDaSemana(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT EXTRACT(ISODOW FROM o.criada_em) AS dia_semana, COUNT(*) AS total
            FROM ocorrencias o
            WHERE o.criada_em >= :inicio AND o.criada_em < :fim
            GROUP BY 1
        `, { inicio, fim });

        return rows.map(r => ({ dia_semana: numero(r.dia_semana), total: numero(r.total) }));
    }

    // Situação (status) das ocorrências registradas no período
    async porStatus(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT o.status, COUNT(*) AS total
            FROM ocorrencias o
            WHERE o.criada_em >= :inicio AND o.criada_em < :fim
            GROUP BY o.status
            ORDER BY total DESC
        `, { inicio, fim });

        return rows.map(r => ({ status: r.status, total: numero(r.total) }));
    }

    // Foto do momento: quantas estão em aberto, atrasadas e O.S. sem prestador
    async situacaoAtual() {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS}),
            agora AS (SELECT now() AT TIME ZONE '${TZ}' AS momento)
            SELECT
                COUNT(*) FILTER (WHERE ${EM_ABERTO}) AS em_aberto,
                COUNT(*) FILTER (WHERE ${EM_ABERTO} AND o.prazo < a.momento) AS atrasadas,
                MAX(EXTRACT(EPOCH FROM a.momento - o.prazo) / 86400) FILTER (
                    WHERE ${EM_ABERTO} AND o.prazo < a.momento
                ) AS maior_atraso_dias,
                (SELECT COUNT(*) FROM ordemservico os
                  WHERE os.usuarioid IS NULL
                    AND (os.status_inicial IS NULL OR os.status_inicial NOT IN ('Concluída', 'Cancelada'))
                ) AS os_sem_prestador
            FROM ocorrencias o, agora a
        `);

        const r = rows[0];
        return {
            em_aberto: numero(r.em_aberto),
            atrasadas: numero(r.atrasadas),
            maior_atraso_dias: r.maior_atraso_dias === null ? null : Math.floor(Number(r.maior_atraso_dias)),
            os_sem_prestador: numero(r.os_sem_prestador)
        };
    }

    // Equipe que atuou no período:
    //  - administradores que validaram ocorrências
    //  - prestadores que receberam ou concluíram O.S.
    async equipeDoPeriodo(inicio, fim) {
        const { rows } = await knex.raw(`
            WITH ordens AS (
                SELECT
                    os.usuarioid,
                    COUNT(*) FILTER (
                        WHERE os.data_atribuicao AT TIME ZONE '${TZ}' >= :inicio
                          AND os.data_atribuicao AT TIME ZONE '${TZ}' < :fim
                    ) AS os_recebidas,
                    COUNT(*) FILTER (
                        WHERE os.status_inicial = 'Concluída'
                          AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' >= :inicio
                          AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' < :fim
                    ) AS os_concluidas,
                    COUNT(*) FILTER (
                        WHERE os.status_inicial IS NULL OR os.status_inicial NOT IN ('Concluída', 'Cancelada')
                    ) AS os_em_aberto,
                    AVG(EXTRACT(EPOCH FROM (p.data_resolucao AT TIME ZONE 'UTC') - COALESCE(os.data_atribuicao, os.data_criacao)) / 3600) FILTER (
                        WHERE os.status_inicial = 'Concluída'
                          AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' >= :inicio
                          AND p.data_resolucao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' < :fim
                    ) AS tempo_medio_horas
                FROM ordemservico os
                INNER JOIN problema p ON p.problemaid = os.problemaid
                WHERE os.usuarioid IS NOT NULL
                GROUP BY os.usuarioid
            ),
            validacoes AS (
                SELECT validado_por AS usuarioid, COUNT(*) AS ocorrencias_validadas
                FROM problema
                WHERE validado_por IS NOT NULL
                  AND data_validacao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' >= :inicio
                  AND data_validacao AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}' < :fim
                GROUP BY validado_por
            )
            SELECT
                u.usuarioid,
                u.nome,
                u.tipo,
                u.cargo,
                COALESCE(v.ocorrencias_validadas, 0) AS ocorrencias_validadas,
                COALESCE(o.os_recebidas, 0) AS os_recebidas,
                COALESCE(o.os_concluidas, 0) AS os_concluidas,
                COALESCE(o.os_em_aberto, 0) AS os_em_aberto,
                o.tempo_medio_horas
            FROM usuario u
            LEFT JOIN ordens o ON o.usuarioid = u.usuarioid
            LEFT JOIN validacoes v ON v.usuarioid = u.usuarioid
            WHERE COALESCE(v.ocorrencias_validadas, 0) + COALESCE(o.os_recebidas, 0) + COALESCE(o.os_concluidas, 0) > 0
            ORDER BY os_concluidas DESC, ocorrencias_validadas DESC, u.nome
        `, { inicio, fim });

        return rows.map(r => ({
            usuarioid: r.usuarioid,
            nome: r.nome,
            tipo: r.tipo,
            cargo: r.cargo,
            ocorrencias_validadas: numero(r.ocorrencias_validadas),
            os_recebidas: numero(r.os_recebidas),
            os_concluidas: numero(r.os_concluidas),
            os_em_aberto: numero(r.os_em_aberto),
            tempo_medio_horas: r.tempo_medio_horas === null ? null : Number(Number(r.tempo_medio_horas).toFixed(1))
        }));
    }

    // Categorias com ocorrências em aberto e nenhum prestador ativo classificado nelas
    async categoriasSemPrestador() {
        const { rows } = await knex.raw(`
            WITH ocorrencias AS (${OCORRENCIAS})
            SELECT o.categoria, COUNT(*) AS em_aberto
            FROM ocorrencias o
            WHERE ${EM_ABERTO}
              AND NOT EXISTS (
                  SELECT 1
                  FROM prestador_categoria pc
                  INNER JOIN usuario u ON u.usuarioid = pc.usuarioid
                  WHERE pc.categoriaid = o.categoriaid AND u.tipo = 'prestador' AND u.ativo = true
              )
            GROUP BY o.categoria
            ORDER BY em_aberto DESC
        `);

        return rows.map(r => ({ categoria: r.categoria, em_aberto: numero(r.em_aberto) }));
    }
}

module.exports = new RelatoriosGerenciaisRepository();
