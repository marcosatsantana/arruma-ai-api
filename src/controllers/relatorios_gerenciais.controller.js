const { ZodError } = require('zod');
const RelatoriosGerenciaisService = require('../services/relatorios_gerenciais.service');
const { gerarHtml } = require('../views/relatorio_inteligente.view');
const { gerarPdf } = require('../views/relatorio_inteligente.pdf');
const { gerarPdfComparativo } = require('../views/relatorio_comparativo.pdf');
const { comparativoSchema, inteligenteSchema } = require('../validators/relatorioSchemas');

function tratarErro(res, error) {
    if (error instanceof ZodError) {
        return res.status(400).json({ success: false, message: error.issues[0].message });
    }
    console.error(error);
    return res.status(500).json({ success: false, message: 'Ocorreu um erro ao gerar o relatório.' });
}

class RelatoriosGerenciaisController {
    // GET /relatorios/comparativo?periodo=mes&referencia=2026-10&formato=json|pdf
    async comparativo(req, res) {
        try {
            const { periodo, referencia, formato } = comparativoSchema.parse(req.query);

            // Sem referência: mês ou ano atual
            const hoje = RelatoriosGerenciaisService.hojeEmBrasilia(); // 'YYYY-MM-DD'
            const referenciaFinal = referencia || (periodo === 'mes' ? hoje.slice(0, 7) : hoje.slice(0, 4));

            const relatorio = await RelatoriosGerenciaisService.gerarComparativo(periodo, referenciaFinal);

            if (formato === 'pdf') {
                const pdf = await gerarPdfComparativo(relatorio);
                res.setHeader('Content-Disposition', `attachment; filename="relatorio-comparativo-${referenciaFinal}.pdf"`);
                return res.type('pdf').send(pdf);
            }
            return res.json({ success: true, ...relatorio });
        } catch (error) {
            return tratarErro(res, error);
        }
    }

    // GET /relatorios/inteligente?dias=30&formato=json|html|pdf
    async inteligente(req, res) {
        try {
            const { dias, formato } = inteligenteSchema.parse(req.query);
            const relatorio = await RelatoriosGerenciaisService.gerarRelatorioInteligente(dias);

            if (formato === 'html') {
                return res.type('html').send(gerarHtml(relatorio));
            }
            if (formato === 'pdf') {
                const pdf = await gerarPdf(relatorio);
                res.setHeader('Content-Disposition', `attachment; filename="relatorio-inteligente-${relatorio.periodo.fim}.pdf"`);
                return res.type('pdf').send(pdf);
            }
            return res.json({ success: true, ...relatorio });
        } catch (error) {
            return tratarErro(res, error);
        }
    }
}

module.exports = new RelatoriosGerenciaisController();
