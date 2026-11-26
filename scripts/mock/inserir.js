/*
 * Insere dados de DEMONSTRAÇÃO (mock) para deixar os relatórios bonitos na apresentação.
 *
 *   npm run mock:inserir     -> insere
 *   npm run mock:remover     -> remove tudo o que foi inserido aqui
 *
 * Todos os registros ficam ligados a usuários com e-mail @mock.arrumaai.com.br,
 * por isso podem ser removidos sem tocar nos dados reais.
 *
 * Histórias que os relatórios vão "descobrir":
 *   - uso crescente do aplicativo de jun/2025 a nov/2026
 *   - período de chuvas (dez a mar) com mais Saneamento e Buraco na via
 *   - focos por bairro (buracos no Jardim América, iluminação no Setor Bueno)
 *   - atendimento ficando mais rápido com o tempo
 *   - um prestador sobrecarregado e algumas ocorrências antigas atrasadas
 *   - segunda-feira como dia de maior demanda
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const knex = require('../../src/database');

const DOMINIO = '@mock.arrumaai.com.br';
const SENHA_PADRAO = 'Mock@123';
const INICIO = new Date('2025-06-01T03:00:00Z'); // 00h de Brasília
const AGORA = new Date();

/* ------------------------------------------------------------------------
 * Sorteio com semente fixa: rodar de novo gera os mesmos dados
 * ---------------------------------------------------------------------- */
let semente = 20261126;
function aleatorio() {
    semente = (semente + 0x6D2B79F5) | 0;
    let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entre = (min, max) => min + aleatorio() * (max - min);
const inteiro = (min, max) => Math.floor(entre(min, max + 1));
const escolher = lista => lista[Math.floor(aleatorio() * lista.length)];
const chance = pct => aleatorio() < pct;
// Escolhe um item usando pesos: { item: peso }
function sortearPeso(pesos) {
    const itens = Object.entries(pesos);
    let alvo = aleatorio() * itens.reduce((s, [, p]) => s + p, 0);
    for (const [item, peso] of itens) {
        alvo -= peso;
        if (alvo <= 0) return item;
    }
    return itens[itens.length - 1][0];
}
// Variação "natural" em torno de 1 (log-normal)
const ruido = () => Math.exp((aleatorio() + aleatorio() + aleatorio() - 1.5) * 0.7);

const horas = h => h * 3600 * 1000;
const somarHoras = (data, h) => new Date(data.getTime() + horas(h));
// Colunas "timestamp sem fuso" do banco guardam a hora em UTC
const semFuso = data => data.toISOString().replace('T', ' ').slice(0, 19);

/* ------------------------------------------------------------------------
 * Cadastros base
 * ---------------------------------------------------------------------- */
const BAIRROS = {
    'Setor Bueno': { lat: -16.7060, lng: -49.2690, ruas: ['Av. T-9', 'Rua T-28', 'Rua T-37', 'Av. T-4'] },
    'Setor Marista': { lat: -16.7000, lng: -49.2580, ruas: ['Rua 1136', 'Av. 85', 'Rua 146', 'Rua 1128'] },
    'Setor Oeste': { lat: -16.6800, lng: -49.2700, ruas: ['Rua 9', 'Av. Assis Chateaubriand', 'Rua 3', 'Rua 15'] },
    'Setor Central': { lat: -16.6790, lng: -49.2540, ruas: ['Av. Goiás', 'Rua 4', 'Av. Anhanguera', 'Rua 8'] },
    'Jardim América': { lat: -16.7150, lng: -49.2850, ruas: ['Av. C-4', 'Rua C-131', 'Av. T-63', 'Rua C-149'] },
    'Setor Universitário': { lat: -16.6800, lng: -49.2400, ruas: ['Praça Universitária', 'Rua 240', '5ª Avenida', 'Rua 227'] },
    'Jardim Goiás': { lat: -16.7050, lng: -49.2350, ruas: ['Av. Jamel Cecílio', 'Rua 55', 'Av. E', 'Rua 14'] },
    'Parque Amazônia': { lat: -16.7300, lng: -49.2800, ruas: ['Av. Rio Verde', 'Rua Rio Claro', 'Av. Amazonas', 'Rua Manaus'] },
    'Setor Pedro Ludovico': { lat: -16.7120, lng: -49.2560, ruas: ['Av. 4ª Radial', 'Rua 1014', 'Av. 1ª Radial', 'Rua 1007'] },
    'Vila Nova': { lat: -16.6700, lng: -49.2430, ruas: ['Rua 210', 'Av. Independência', 'Rua 204', 'Rua 215'] }
};
const REFERENCIAS = ['Em frente à padaria', 'Próximo ao ponto de ônibus', 'Esquina com a praça', 'Ao lado da farmácia',
    'Perto da escola municipal', 'Em frente ao supermercado', 'Próximo à igreja', 'Ao lado do posto de saúde'];

// Configuração por categoria (usa o nome cadastrado na tabela "categoria").
// ritmo: < 1 a equipe costuma resolver antes do prazo; > 1 costuma atrasar
const CATEGORIAS = {
    'Buraco na via': {
        imagem: 'buraco-na-via.jpg', peso: 30, chuva: 1.6, ritmo: 1.15,
        bairros: { 'Jardim América': 5, 'Parque Amazônia': 3, 'Vila Nova': 2 },
        prioridades: { baixa: 2, media: 4, alta: 3, critica: 1 },
        descricoes: ['Buraco grande no meio da pista, carros desviando pela contramão.',
            'Cratera aumentou depois da chuva e já danificou pneus.',
            'Asfalto cedeu perto do bueiro, risco para motociclistas.',
            'Vários buracos seguidos na faixa da direita.'],
        tituloOs: 'Tapa-buraco', servico: 'Recomposição asfáltica com massa quente e sinalização do trecho.'
    },
    'Iluminação': {
        imagem: 'iluminacao.jpg', peso: 28, chuva: 1.0, ritmo: 0.75,
        bairros: { 'Setor Bueno': 5, 'Setor Oeste': 2, 'Setor Marista': 2 },
        prioridades: { baixa: 3, media: 4, alta: 2, critica: 0.5 },
        descricoes: ['Poste apagado há vários dias, rua muito escura à noite.',
            'Lâmpada piscando sem parar no poste da esquina.',
            'Três postes seguidos sem iluminação perto da praça.',
            'Luminária quebrada e pendurada no poste.'],
        tituloOs: 'Troca de lâmpada / reparo de luminária', servico: 'Substituição da lâmpada por LED e verificação do relé fotoelétrico.'
    },
    'Saneamento': {
        imagem: 'saneamento.jpg', peso: 20, chuva: 2.2, ritmo: 1.2,
        bairros: { 'Setor Pedro Ludovico': 4, 'Vila Nova': 3, 'Parque Amazônia': 2 },
        prioridades: { baixa: 2, media: 4, alta: 3, critica: 1 },
        descricoes: ['Bueiro entupido causando alagamento na rua.',
            'Esgoto a céu aberto com mau cheiro forte.',
            'Vazamento de água tratada na calçada há dois dias.',
            'Boca de lobo sem tampa, perigo para pedestres.'],
        tituloOs: 'Desobstrução de rede / reparo de vazamento', servico: 'Limpeza da galeria pluvial e reparo da tubulação danificada.'
    },
    'Segurança': {
        imagem: 'seguranca.jpg', peso: 10, chuva: 1.0, ritmo: 0.85,
        bairros: { 'Setor Central': 4, 'Setor Universitário': 3 },
        prioridades: { baixa: 1, media: 3, alta: 4, critica: 2 },
        descricoes: ['Praça sem iluminação e com mato alto, moradores com medo de passar.',
            'Semáforo desligado em cruzamento movimentado.',
            'Grade de proteção da passarela quebrada.',
            'Calçada interditada sem sinalização para pedestres.'],
        tituloOs: 'Correção de risco à segurança', servico: 'Isolamento da área, reparo e instalação de sinalização provisória.'
    },
    'Transporte': {
        imagem: 'transporte.jpg', peso: 12, chuva: 1.1, ritmo: 0.95,
        bairros: { 'Setor Universitário': 3, 'Jardim Goiás': 3, 'Setor Central': 2 },
        prioridades: { baixa: 3, media: 4, alta: 2, critica: 0.5 },
        descricoes: ['Abrigo do ponto de ônibus destruído, passageiros na chuva.',
            'Placa de parada de ônibus caída na calçada.',
            'Faixa de pedestres apagada em frente à escola.',
            'Lombada sem pintura causando acidentes.'],
        tituloOs: 'Manutenção de mobiliário urbano / sinalização', servico: 'Reparo do mobiliário e repintura da sinalização horizontal.'
    }
};

const PRIORIDADE_OS = { baixa: ['Baixa', '5 dias'], media: ['Média', '3 dias'], alta: ['Alta', '1 dia'], critica: ['Crítica', '4 horas'] };

const ADMINISTRADORES = [
    { nome: 'Ana Paula Ribeiro', cargo: 'Coordenadora de Manutenção', peso: 65 },
    { nome: 'Carlos Eduardo Lima', cargo: 'Fiscal de Obras', peso: 35 }
];
// "peso" maior = recebe mais O.S. (Marcos fica sobrecarregado de propósito)
const PRESTADORES = [
    { nome: 'Roberto Alves', cargo: 'Eletricista', categorias: ['Iluminação'], peso: 1 },
    { nome: 'Fernanda Costa', cargo: 'Eletricista', categorias: ['Iluminação', 'Segurança'], peso: 1 },
    { nome: 'Marcos Vinícius Souza', cargo: 'Operador de pavimentação', categorias: ['Buraco na via'], peso: 2.5 },
    { nome: 'Paulo Henrique Dias', cargo: 'Operador de pavimentação', categorias: ['Buraco na via', 'Transporte'], peso: 1 },
    { nome: 'Juliana Martins', cargo: 'Técnica de saneamento', categorias: ['Saneamento'], peso: 1 },
    { nome: 'Ricardo Gomes', cargo: 'Encanador', categorias: ['Saneamento', 'Buraco na via'], peso: 1 },
    { nome: 'Tatiane Rocha', cargo: 'Técnica de sinalização', categorias: ['Transporte'], peso: 1 },
    { nome: 'Diego Fernandes', cargo: 'Agente de manutenção', categorias: ['Segurança'], peso: 1 }
];
const NOMES = ['Maria', 'José', 'Ana', 'João', 'Francisca', 'Antônio', 'Adriana', 'Carlos', 'Juliana', 'Paulo', 'Márcia',
    'Pedro', 'Aline', 'Lucas', 'Patrícia', 'Gabriel', 'Camila', 'Rafael', 'Larissa', 'Bruno', 'Letícia', 'Felipe',
    'Vanessa', 'Thiago', 'Beatriz', 'Gustavo', 'Renata', 'Mateus', 'Sandra', 'Leonardo'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Lima', 'Carvalho', 'Ferreira', 'Rodrigues',
    'Almeida', 'Nascimento', 'Araújo', 'Barbosa', 'Cardoso', 'Moreira', 'Teixeira', 'Mendes', 'Freitas'];

const semAcento = texto => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
let cpfSequencial = 90000000000; // CPFs fictícios começando com 9 (não colidem com os reais de teste)

/* ------------------------------------------------------------------------
 * Linha do tempo
 * ---------------------------------------------------------------------- */
const PESO_DIA_SEMANA = [0.6, 1.7, 1.2, 1.1, 1.0, 1.0, 0.7]; // domingo..sábado (segunda é pico)
const MESES_DE_CHUVA = [11, 0, 1, 2]; // dez, jan, fev, mar (getUTCMonth)

// Data aleatória dentro do mês, respeitando o peso do dia da semana e horário comercial/noite
function dataNoMes(ano, mes, ultimoDia) {
    for (;;) {
        const dia = inteiro(1, ultimoDia);
        const data = new Date(Date.UTC(ano, mes, dia, 3)); // 00h de Brasília
        if (aleatorio() * 1.7 <= PESO_DIA_SEMANA[data.getUTCDay()]) {
            return somarHoras(data, entre(7, 22));
        }
    }
}

/* ------------------------------------------------------------------------
 * Execução
 * ---------------------------------------------------------------------- */
async function inserirEmLotes(trx, tabela, linhas, coluna, tamanho = 100) {
    const ids = [];
    for (let i = 0; i < linhas.length; i += tamanho) {
        const lote = await trx(tabela).insert(linhas.slice(i, i + tamanho)).returning(coluna);
        ids.push(...lote.map(r => r[coluna]));
    }
    return ids;
}

async function main() {
    const existentes = await knex('usuario').where('email', 'like', `%${DOMINIO}`).count('* as total').first();
    if (Number(existentes.total) > 0) {
        console.log('Os dados mock já existem. Rode "npm run mock:remover" antes de inserir de novo.');
        return;
    }

    const categoriasDb = await knex('categoria').select('categoriaid', 'nome');
    const prioridadesDb = await knex('prioridade').select('prioridadeid', 'nome', 'prazo_horas');
    const idCategoria = nome => categoriasDb.find(c => c.nome === nome).categoriaid;
    const idPrioridade = nome => prioridadesDb.find(p => p.nome === nome).prioridadeid;
    const prazoHoras = nome => prioridadesDb.find(p => p.nome === nome).prazo_horas; // crítica 4h ... baixa 120h
    const imagens = Object.fromEntries(Object.entries(CATEGORIAS).map(([nome, cfg]) => [nome,
        'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, 'imagens', cfg.imagem)).toString('base64')]));

    const senha = await bcrypt.hash(SENHA_PADRAO, 6);
    const usuarioBase = (nome, tipo, cargo, criadoEm) => ({
        nome, tipo, cargo, senha,
        email: `${semAcento(nome).replace(/ /g, '.')}${DOMINIO}`,
        cpf: String(cpfSequencial++),
        telefone: `629${inteiro(80000000, 99999999)}`,
        ativo: true,
        data_criacao: semFuso(criadoEm)
    });

    await knex.transaction(async trx => {
        // 1. Equipe: administradores e prestadores (com as categorias que atendem)
        const admins = [];
        for (const a of ADMINISTRADORES) {
            const [u] = await trx('usuario').insert(usuarioBase(a.nome, 'admin', a.cargo, INICIO)).returning('usuarioid');
            admins.push({ ...a, id: u.usuarioid });
        }
        const prestadores = [];
        for (const p of PRESTADORES) {
            const [u] = await trx('usuario').insert(usuarioBase(p.nome, 'prestador', p.cargo, INICIO)).returning('usuarioid');
            await trx('prestador_categoria').insert(p.categorias.map(c => ({ usuarioid: u.usuarioid, categoriaid: idCategoria(c) })));
            prestadores.push({ ...p, id: u.usuarioid });
        }

        // 2. Cidadãos: cadastros espalhados no tempo (adoção crescente do app)
        const totalDias = (AGORA - INICIO) / horas(24);
        const cidadaos = [];
        for (let i = 0; i < 45; i++) {
            const nome = `${NOMES[i % NOMES.length]} ${escolher(SOBRENOMES)} ${escolher(SOBRENOMES)}`;
            const criadoEm = somarHoras(INICIO, 24 * (totalDias * Math.sqrt(aleatorio()) - 10));
            const cidadao = usuarioBase(nome, 'cidadao', 'usuario', criadoEm);
            cidadao.email = `${semAcento(nome).replace(/ /g, '.')}.${i + 1}${DOMINIO}`; // número evita e-mail repetido
            const [u] = await trx('usuario').insert(cidadao).returning('usuarioid');
            cidadaos.push({ id: u.usuarioid, criadoEm });
        }

        // 3. Ocorrências mês a mês
        const ocorrencias = [];
        const totalMeses = (AGORA.getUTCFullYear() - 2025) * 12 + AGORA.getUTCMonth() - 5 + 1;
        for (let m = 0; m < totalMeses; m++) {
            const ano = 2025 + Math.floor((5 + m) / 12);
            const mes = (5 + m) % 12;
            const progresso = m / Math.max(totalMeses - 1, 1);
            const chuva = MESES_DE_CHUVA.includes(mes);
            const mesAtual = ano === AGORA.getUTCFullYear() && mes === AGORA.getUTCMonth();
            const ultimoDia = mesAtual ? AGORA.getUTCDate() - 1 : new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
            const volume = Math.round((12 + 20 * progresso) * (chuva ? 1.35 : 1) * (ultimoDia / 30) * entre(0.9, 1.1));

            for (let i = 0; i < volume; i++) {
                const nomeCategoria = sortearPeso(Object.fromEntries(Object.entries(CATEGORIAS)
                    .map(([nome, cfg]) => [nome, cfg.peso * (chuva ? cfg.chuva : 1)])));
                const cfg = CATEGORIAS[nomeCategoria];
                const criadaEm = dataNoMes(ano, mes, Math.max(ultimoDia, 1));
                const autores = cidadaos.filter(c => c.criadoEm <= criadaEm);
                ocorrencias.push({
                    categoria: nomeCategoria, cfg, criadaEm, progresso,
                    autor: (autores.length ? escolher(autores) : cidadaos[0]).id,
                    prioridade: sortearPeso(cfg.prioridades),
                    bairro: sortearPeso({ ...Object.fromEntries(Object.keys(BAIRROS).map(b => [b, 1])), ...cfg.bairros })
                });
            }
        }

        // 4. Ciclo de vida de cada ocorrência: validação -> O.S. -> prestador -> resolução
        for (const o of ocorrencias) {
            // Tempo total até resolver = prazo da prioridade × fator.
            // fator < 1 resolve dentro do prazo. Ele cai com o tempo (o atendimento melhora):
            // no início ~30% ficam no prazo; nos meses recentes, ~85%.
            const prazo = prazoHoras(o.prioridade);
            const fator = (1.3 - 0.75 * o.progresso) * o.cfg.ritmo * ruido();
            const total = Math.max(prazo * fator, 0.5);

            // As etapas acontecem em frações do tempo total, sempre em ordem
            o.cancelada = chance(0.04);
            o.validadaEm = somarHoras(o.criadaEm, total * entre(0.05, 0.2));
            o.osCriadaEm = somarHoras(o.validadaEm, total * entre(0.01, 0.04));
            o.atribuidaEm = somarHoras(o.osCriadaEm, total * entre(0.03, 0.12));
            o.resolvidaEm = somarHoras(o.criadaEm, total);
            o.semPrestador = o.osCriadaEm > somarHoras(AGORA, -24 * 12) && chance(0.3);

            // Ocorrências cujo prazo ainda não venceu: a maioria continua em andamento (fila em dia)
            if (somarHoras(o.criadaEm, prazo) > AGORA && chance(0.85)) o.resolvidaEm = null;
            // Algumas ocorrências antigas "esquecidas" geram o alerta de atraso
            if (o.progresso > 0.7 && o.progresso < 0.95 && chance(0.03)) o.resolvidaEm = null;

            o.validada = !o.cancelada && o.validadaEm <= AGORA;
            o.temOs = o.validada && o.osCriadaEm <= AGORA;
            o.prestador = o.temOs && !o.semPrestador && o.atribuidaEm <= AGORA
                ? sortearPeso(Object.fromEntries(prestadores.filter(p => p.categorias.includes(o.categoria)).map(p => [p.id, p.peso])))
                : null;
            o.resolvida = Boolean(o.prestador) && o.resolvidaEm !== null && o.resolvidaEm <= AGORA;

            if (o.cancelada) o.statusid = 6;
            else if (o.resolvida) o.statusid = 3;
            else if (o.prestador) o.statusid = chance(0.5) ? 2 : 5;
            else if (o.temOs) o.statusid = 4;
            else o.statusid = 1;
        }

        // 5. Inserções em lote
        const localizacoes = await inserirEmLotes(trx, 'localizacao', ocorrencias.map(o => {
            const b = BAIRROS[o.bairro];
            return {
                latitude: (b.lat + entre(-0.006, 0.006)).toFixed(6),
                longitude: (b.lng + entre(-0.006, 0.006)).toFixed(6),
                rua: escolher(b.ruas), ponto_referencia: escolher(REFERENCIAS), bairro: o.bairro
            };
        }), 'localizacaoid');

        const problemas = await inserirEmLotes(trx, 'problema', ocorrencias.map((o, i) => ({
            descricao: escolher(o.cfg.descricoes),
            usuarioid: o.autor,
            localizacaoid: localizacoes[i],
            statusid: o.statusid,
            categoriaid: idCategoria(o.categoria),
            prioridadeid: idPrioridade(o.prioridade),
            bairro: o.bairro,
            validado: o.validada,
            validado_por: o.validada ? Number(sortearPeso(Object.fromEntries(admins.map(a => [a.id, a.peso])))) : null,
            data_validacao: o.validada ? semFuso(o.validadaEm) : null,
            data_criacao: semFuso(o.criadaEm),
            data_resolucao: o.resolvida ? semFuso(o.resolvidaEm) : null
        })), 'problemaid');
        ocorrencias.forEach((o, i) => { o.problemaid = problemas[i]; });

        await inserirEmLotes(trx, 'imagem', ocorrencias.map(o => ({ dados: imagens[o.categoria], problemaid: o.problemaid })), 'imagemid', 25);

        const comOs = ocorrencias.filter(o => o.temOs);
        const ordens = await inserirEmLotes(trx, 'ordemservico', comOs.map(o => {
            let status = 'Pendente';
            if (o.resolvida) status = 'Concluída';
            else if (o.prestador) status = sortearPeso({ 'Atribuída': 3, 'Em andamento': 4, 'Aguardando material': 1 });
            const [prioridade, prazo] = PRIORIDADE_OS[o.prioridade];
            return {
                prioridade, prazo_estimado: prazo, status_inicial: status,
                titulo_os: `${o.cfg.tituloOs} - ${o.bairro}`,
                descricao_servico: o.cfg.servico,
                problemaid: o.problemaid,
                categoriaid: idCategoria(o.categoria),
                usuarioid: o.prestador ? Number(o.prestador) : null,
                data_criacao: o.osCriadaEm.toISOString(),
                data_atribuicao: o.prestador ? o.atribuidaEm.toISOString() : null,
                previsao_inicio: somarHoras(o.atribuidaEm, entre(1, 24)).toISOString()
            };
        }), 'idordem');
        comOs.forEach((o, i) => { o.idordem = ordens[i]; });

        const observacoes = comOs.filter(o => o.prestador && chance(0.35)).map(o => ({
            idordem: o.idordem,
            observacao: escolher(['Equipe a caminho do local.', 'Material solicitado ao almoxarifado.',
                'Serviço iniciado, previsão de término hoje.', 'Local isolado para segurança dos pedestres.']),
            data_criacao: somarHoras(o.atribuidaEm, entre(0.5, 6)).toISOString()
        })).filter(obs => new Date(obs.data_criacao) <= AGORA);
        await inserirEmLotes(trx, 'observacoes_os', observacoes, 'observacaoid');

        // 6. Notificações (o que o cidadão e o prestador receberiam no app)
        const notificacoes = [];
        const avisar = (usuarioid, statusid, problemaid, mensagem, quando) => notificacoes.push({
            usuarioid, statusid, problemaid, mensagem, data_envio: semFuso(quando), lida: quando < somarHoras(AGORA, -24 * 3)
        });
        for (const o of ocorrencias) {
            avisar(o.autor, 1, o.problemaid, 'Problema aberto e aguardando análise.', o.criadaEm);
            if (o.temOs) avisar(o.autor, o.statusid, o.problemaid, 'Sua ocorrência foi validada e atribuída a uma ordem de serviço.', o.osCriadaEm);
            if (o.prestador) avisar(Number(o.prestador), 5, o.problemaid, `Você foi vinculado à ordem de serviço #${o.idordem}`, o.atribuidaEm);
            if (o.resolvida) avisar(o.autor, 3, o.problemaid, 'Sua ocorrência foi concluída com sucesso!', o.resolvidaEm);
        }
        await inserirEmLotes(trx, 'notificacao', notificacoes, 'notificacaoid', 200);

        console.log('Dados mock inseridos:');
        console.log(`  usuários: ${admins.length} administradores, ${prestadores.length} prestadores, ${cidadaos.length} cidadãos`);
        console.log(`  ocorrências: ${ocorrencias.length} (${ocorrencias.filter(o => o.resolvida).length} resolvidas)`);
        console.log(`  ordens de serviço: ${ordens.length} · observações: ${observacoes.length} · notificações: ${notificacoes.length}`);
        console.log(`  login de qualquer usuário mock: <email>${DOMINIO} / senha ${SENHA_PADRAO}`);
    });
}

main()
    .catch(error => {
        console.error('Erro ao inserir os dados mock (nada foi gravado):', error.message);
        process.exitCode = 1;
    })
    .finally(() => knex.destroy());
