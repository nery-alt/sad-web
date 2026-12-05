// Documentos da família (RG, CPF, CNH, cartão do banco, comprovante...) anexados à ficha da Assistência.
// Os arquivos ficam num bucket PRIVADO (docs-familias). No Relatório Social eles saem num anexo no TAMANHO REAL do documento
// (um cartão ocupa o tamanho de um cartão, não a página inteira); o comprovante de residência sai em página própria.
import { esc } from './laudoAlvara'

export type TipoDoc = 'rg' | 'cpf' | 'cnh' | 'cartao' | 'comprovante' | 'outro'
export const TIPOS_DOC: { id: TipoDoc; rotulo: string; larguraMm: number }[] = [
  { id: 'rg', rotulo: 'RG', larguraMm: 86 },
  { id: 'cpf', rotulo: 'CPF', larguraMm: 86 },
  { id: 'cnh', rotulo: 'CNH (habilitação)', larguraMm: 86 },
  { id: 'cartao', rotulo: 'Cartão do banco', larguraMm: 86 },
  { id: 'comprovante', rotulo: 'Comprovante de residência', larguraMm: 150 },
  { id: 'outro', rotulo: 'Outro documento', larguraMm: 86 },
]
export const rotuloTipo = (t: string) => TIPOS_DOC.find(x => x.id === t)?.rotulo || 'Documento'
export const larguraPadrao = (t: string) => TIPOS_DOC.find(x => x.id === t)?.larguraMm || 86

export interface DocumentoFamilia {
  id: number
  atendimento_id: number
  tipo: TipoDoc
  descricao: string | null
  caminho: string
  largura_mm: number
  incluir_relatorio: boolean
  ordem: number
  corte_esq: number
  corte_dir: number
  corte_topo: number
  corte_base: number
}

// Documento já recortado e em JPEG, pronto para entrar no Word
export interface DocumentoRel {
  bytes: Uint8Array
  larguraMm: number
  alturaMm: number
  legenda: string
  paginaPropria: boolean   // comprovante e documentos largos: uma página só para ele
}

export const LARGURA_PAR_MM = 87       // documento até esta largura divide a linha com outro (dois por linha)
const MAX_ALTURA_CARTAO_MM = 120
const MAX_ALTURA_PAGINA_MM = 215

export const legendaDoc = (d: Pick<DocumentoFamilia, 'tipo' | 'descricao'>) => {
  const desc = (d.descricao || '').trim().replace(/\s+/g, ' ')
  return desc ? `${rotuloTipo(d.tipo)} – ${desc}` : rotuloTipo(d.tipo)
}

// ---------- Navegador: recorta e reduz ----------
// O recorte são margens em % tiradas de cada lado (o que sobra do fundo da foto). Devolve o JPEG e o tamanho real em mm.
export async function prepararDocumento(origem: Blob, d: Pick<DocumentoFamilia, 'tipo' | 'descricao' | 'largura_mm' | 'corte_esq' | 'corte_dir' | 'corte_topo' | 'corte_base'>): Promise<DocumentoRel> {
  const bmp = await createImageBitmap(origem)
  const sx = Math.round(bmp.width * d.corte_esq / 100), sy = Math.round(bmp.height * d.corte_topo / 100)
  const sw = Math.max(20, Math.round(bmp.width * (1 - (d.corte_esq + d.corte_dir) / 100)))
  const sh = Math.max(20, Math.round(bmp.height * (1 - (d.corte_topo + d.corte_base) / 100)))
  const paginaPropria = d.tipo === 'comprovante' || d.largura_mm > LARGURA_PAR_MM
  const maxAltura = paginaPropria ? MAX_ALTURA_PAGINA_MM : MAX_ALTURA_CARTAO_MM
  let larguraMm = d.largura_mm
  let alturaMm = larguraMm * sh / sw
  if (alturaMm > maxAltura) { alturaMm = maxAltura; larguraMm = maxAltura * sw / sh }
  const pxL = Math.min(sw, Math.max(500, Math.min(1800, Math.round(larguraMm / 25.4 * 220))))
  const pxA = Math.round(pxL * sh / sw)
  const canvas = document.createElement('canvas')
  canvas.width = pxL; canvas.height = pxA
  canvas.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, pxL, pxA)
  const blob = await new Promise<Blob>((ok, erro) => canvas.toBlob(b => b ? ok(b) : erro(new Error('Falha ao processar o documento')), 'image/jpeg', 0.88))
  return { bytes: new Uint8Array(await blob.arrayBuffer()), larguraMm, alturaMm, legenda: legendaDoc(d), paginaPropria }
}

// Gira a imagem de 90 em 90 graus (a foto do celular às vezes vem deitada) e devolve a nova imagem
export async function girarImagem(origem: Blob, graus: 90 | -90): Promise<Blob> {
  const bmp = await createImageBitmap(origem)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.height; canvas.height = bmp.width
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(graus * Math.PI / 180)
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  return new Promise<Blob>((ok, erro) => canvas.toBlob(b => b ? ok(b) : erro(new Error('Falha ao girar a imagem')), 'image/jpeg', 0.88))
}

// ---------- Word ----------
const EMU_MM = 36000
const FONTE = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
const texto = (t: string, o: { b?: boolean; i?: boolean; sz?: number } = {}) =>
  `<w:r><w:rPr>${FONTE}${o.b ? '<w:b/><w:bCs/>' : ''}${o.i ? '<w:i/><w:iCs/>' : ''}<w:color w:val="000000"/><w:sz w:val="${o.sz ?? 20}"/><w:szCs w:val="${o.sz ?? 20}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`

function desenho(rId: string, larguraMm: number, alturaMm: number, id: number): string {
  const cx = Math.round(larguraMm * EMU_MM), cy = Math.round(alturaMm * EMU_MM)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Documento ${id - 9000}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="documento${id - 9000}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:ln w="6350"><a:solidFill><a:srgbClr val="808080"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

const paragrafoCentro = (conteudo: string, o: { depois?: number; novaPagina?: boolean; manter?: boolean } = {}) =>
  `<w:p><w:pPr>${o.manter ? '<w:keepNext/>' : ''}${o.novaPagina ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="${o.depois ?? 0}" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>${conteudo}</w:p>`

export interface MidiaWord { id: string; arquivo: string; bytes: Uint8Array }

// Anexo "DOCUMENTOS DA FAMÍLIA": cartões e documentos pequenos juntos, dois por linha, no tamanho real;
// comprovante (e documento largo) cada um em página própria. Devolve o XML e as imagens a gravar no .docx.
export function montarAnexoDocumentos(docs: DocumentoRel[]): { xml: string; midias: MidiaWord[] } {
  const midias: MidiaWord[] = []
  let seq = 0
  const nova = (d: DocumentoRel) => { seq++; const id = `rIdDocF${seq}`; midias.push({ id, arquivo: `media/docfamilia${seq}.jpeg`, bytes: d.bytes }); return { id, n: 9000 + seq } }
  const legenda = (d: DocumentoRel) => paragrafoCentro(texto(d.legenda, { i: true, sz: 18 }), { depois: 160 })

  const pequenos = docs.filter(d => !d.paginaPropria)
  const paginas = docs.filter(d => d.paginaPropria)
  const out: string[] = []
  out.push(paragrafoCentro(texto('ANEXO/DOCUMENTOS DA FAMÍLIA', { b: true, sz: 24 }), { depois: 200, novaPagina: true, manter: true }))

  if (pequenos.length) {
    const CEL = 4960   // 87,5 mm por coluna; a tabela é um pouco mais larga que o texto e fica centralizada
    const celula = (d: DocumentoRel, larg: number, span = 1) => {
      const m = nova(d)
      return `<w:tc><w:tcPr><w:tcW w:w="${larg}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}</w:tcPr>` +
        paragrafoCentro(desenho(m.id, d.larguraMm, d.alturaMm, m.n), { manter: true, depois: 40 }) + legenda(d) + '</w:tc>'
    }
    const linhas: string[] = []
    for (let i = 0; i < pequenos.length;) {
      const a = pequenos[i], b = pequenos[i + 1]
      const par = a.larguraMm <= LARGURA_PAR_MM && b && b.larguraMm <= LARGURA_PAR_MM
      if (par) { linhas.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${celula(a, CEL)}${celula(b, CEL)}</w:tr>`); i += 2 }
      else { linhas.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${celula(a, CEL * 2, 2)}</w:tr>`); i += 1 }
    }
    out.push(`<w:tbl><w:tblPr><w:tblW w:w="${CEL * 2}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/>` +
      `<w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>` +
      `<w:tblGrid><w:gridCol w:w="${CEL}"/><w:gridCol w:w="${CEL}"/></w:tblGrid>${linhas.join('')}</w:tbl>`)
  }

  paginas.forEach((d, k) => {
    const m = nova(d)
    // sem documentos pequenos, o primeiro documento de página própria fica logo abaixo do título (sem página em branco)
    const novaPagina = pequenos.length > 0 || k > 0
    out.push(paragrafoCentro(desenho(m.id, d.larguraMm, d.alturaMm, m.n), { novaPagina, depois: 40, manter: true }))
    out.push(legenda(d))
  })
  // o corpo do Word não pode terminar numa tabela
  out.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>')
  return { xml: out.join(''), midias }
}
