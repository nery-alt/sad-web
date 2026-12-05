// Termo de Consentimento para Registro Fotográfico da Assistência Social.
// O texto é um só: sai no pé do Termo de Doação e, automaticamente, no Relatório Social (primeira página).
import { esc } from './laudoAlvara'

export const TITULO_CONSENTIMENTO = 'Termo de Consentimento para Registro Fotográfico'
export const TEXTO_CONSENTIMENTO =
  'Declaro para os devidos fins que autorizo a equipe técnica de Assistência Social da SECRETARIA MUNICIPAL DE DEFESA CIVIL E PATRIMONIAL – SEMDCEP, ' +
  'situada na Rua Monteiro de Souza, nº 278 – Centro, Tefé – Amazonas – Brasil, a utilizar e registrar fotograficamente a minha imagem e a da minha residência, ' +
  'para fins de confecção de documentos e relatórios internos e externos. Declaro estar ciente de que a referida imagem será utilizada exclusivamente ' +
  'para os fins mencionados acima e não será divulgada ou utilizada para outros propósitos sem a minha autorização prévia e por escrito.'
export const FECHO_CONSENTIMENTO = 'Por ser esta a expressão da verdade, afirmo o presente.'

const FONTE = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
const run = (t: string, o: { b?: boolean; sz?: number } = {}) =>
  `<w:r><w:rPr>${FONTE}${o.b ? '<w:b/><w:bCs/>' : ''}<w:color w:val="000000"/><w:sz w:val="${o.sz ?? 20}"/><w:szCs w:val="${o.sz ?? 20}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`
const par = (conteudo: string, o: { jc?: string; antes?: number; depois?: number } = {}) =>
  `<w:p><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${o.antes ?? 0}" w:after="${o.depois ?? 60}" w:line="250" w:lineRule="auto"/><w:jc w:val="${o.jc ?? 'both'}"/></w:pPr>${conteudo}</w:p>`

export interface AssinaturaTermo { nome: string; l1: string; l2?: string }

const SEM_BORDA = '<w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>'
function tabelaAssinaturas(pessoas: AssinaturaTermo[]): string {
  const p = (t: string, b: boolean) =>
    `<w:p><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr>${run(t, { b, sz: 20 })}</w:p>`
  const celula = (a: AssinaturaTermo) =>
    `<w:tc><w:tcPr><w:tcW w:w="4252" w:type="dxa"/></w:tcPr>${p('_____________________________', false)}${p(a.nome, true)}${p(a.l1, false)}${a.l2 ? p(a.l2, false) : ''}</w:tc>`
  const colunas = Math.min(2, pessoas.length)
  return `<w:tbl><w:tblPr><w:tblW w:w="${4252 * colunas}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${SEM_BORDA}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="0000"/></w:tblPr>` +
    `<w:tblGrid>${'<w:gridCol w:w="4252"/>'.repeat(colunas)}</w:tblGrid><w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="600"/></w:trPr>${pessoas.slice(0, 2).map(celula).join('')}</w:tr></w:tbl>`
}

// Bloco do Word (título, texto, fecho, data e assinaturas). Fica junto: não quebra de página no meio.
export function blocoConsentimento(o: { dataLinha: string; assinaturas: AssinaturaTermo[] }): string {
  return [
    par(run(TITULO_CONSENTIMENTO, { b: true, sz: 22 }), { jc: 'center', antes: 200, depois: 60 }),
    par(run(TEXTO_CONSENTIMENTO, { sz: 19 }), { depois: 60 }),
    par(run(FECHO_CONSENTIMENTO, { sz: 20 }), { jc: 'left', depois: 40 }),
    par(run(o.dataLinha, { sz: 20 }), { jc: 'right', depois: 120 }),
    tabelaAssinaturas(o.assinaturas),
    `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>`,
  ].join('')
}
