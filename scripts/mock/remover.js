/*
 * Remove TODOS os dados de demonstração inseridos por scripts/mock/inserir.js.
 *
 *   npm run mock:remover
 *
 * Identifica os mocks pelos usuários com e-mail @mock.arrumaai.com.br e apaga,
 * numa única transação, tudo o que está ligado a eles. Dados reais não são tocados.
 */
require('dotenv').config();
const knex = require('../../src/database');

const DOMINIO = '@mock.arrumaai.com.br';

async function main() {
    await knex.transaction(async trx => {
        const usuarios = (await trx('usuario').where('email', 'like', `%${DOMINIO}`).pluck('usuarioid'));
        if (!usuarios.length) {
            console.log('Nenhum dado mock encontrado.');
            return;
        }

        const problemas = await trx('problema').whereIn('usuarioid', usuarios).pluck('problemaid');
        const localizacoes = await trx('problema').whereIn('problemaid', problemas).pluck('localizacaoid');

        // Notificações primeiro (referenciam usuários e problemas)
        const notificacoes = await trx('notificacao')
            .whereIn('usuarioid', usuarios).orWhereIn('problemaid', problemas).del();

        // Apagar o problema apaga em cascata: imagens, ordens de serviço e observações
        const ordens = await trx('ordemservico').whereIn('problemaid', problemas).count('* as total').first();
        await trx('problema').whereIn('problemaid', problemas).del();
        await trx('localizacao').whereIn('localizacaoid', localizacoes).del();

        // Apagar o usuário apaga em cascata a classificação do prestador (prestador_categoria)
        await trx('usuario').whereIn('usuarioid', usuarios).del();

        console.log('Dados mock removidos:');
        console.log(`  usuários: ${usuarios.length} · ocorrências: ${problemas.length} · ordens de serviço: ${ordens.total}`);
        console.log(`  localizações: ${localizacoes.length} · notificações: ${notificacoes}`);
    });
}

main()
    .catch(error => {
        console.error('Erro ao remover os dados mock (nada foi apagado):', error.message);
        process.exitCode = 1;
    })
    .finally(() => knex.destroy());
