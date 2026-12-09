// Gera o Relatório Técnico de Vistoria em Word a partir do modelo oficial em /relatorio-vistoria.docx
// (mesmo cabeçalho, rodapé, marca d'água, VISTO e assinaturas do laudo de alvará; anexo com 1 a 8 fotos).
import JSZip from 'jszip'
import type { Servidor } from './requerimentoAlvara'
import { type Visto, type FotoLaudo, run, quebra, runsMarcados, trocarParagrafo, tabelaAssinaturas, esc, linhasRotuladas } from './laudoAlvara'

export interface DadosRelatorio {
  numero: string                                         // "120/2026"
  solicitante: string                                    // vai no quadro do topo
  ocorrencia: string                                     // vai no quadro do topo
  identificacao: [string, string | null | undefined][]   // CPF, Telefone, Endereço...
  objeto: string[]                                       // parágrafos
  situacao: string[]
  recomendacoes: string[]                                // itens, sem o número
  conclusao: string[]
  assinantes: Servidor[]
  visto: Visto
  dataEmissao: string                                    // AAAA-MM-DD
  fotos: FotoLaudo[]                                     // até 48, na ordem (4 por página do anexo)
}

// Até 6 endereços com 8 fotos cada
export const MAX_FOTOS_RELATORIO = 48

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

const fim = (xml: string, i: number) => xml.indexOf('</w:p>', i) + '</w:p>'.length
const inicioP = (xml: string, i: number) => xml.lastIndexOf('<w:p>', i)

// Linhas do quadro do topo (PROTOCOLO / SOLICITANTE / OCORRÊNCIA) correm ao lado do quadro do VISTO:
// passando de ~50 caracteres, o texto entra por baixo dele. Quebra em linhas, preferindo " / " e " – ".
const LARGURA_TOPO = 50
export function quebrarTopo(rotulo: string, valor: string): string[] {
  const linhas: string[] = []
  let resto = valor.trim().replace(/\s+/g, ' ')
  let cabe = LARGURA_TOPO - rotulo.length
  while (resto.length > cabe) {
    const trecho = resto.slice(0, cabe + 1)
    const sep = Math.max(trecho.lastIndexOf(' / '), trecho.lastIndexOf(' – '), trecho.lastIndexOf(' - '))
    let corte = sep > cabe * 0.4 ? sep : trecho.lastIndexOf(' ')
    if (corte <= 0) corte = cabe
    linhas.push(resto.slice(0, corte).trim())
    resto = resto.slice(corte).trim().replace(/^[/–-]\s*/, '')
    cabe = LARGURA_TOPO
  }
  linhas.push(resto)
  return linhas
}

// Numa página do anexo (uma tabela de 2x2 quadros), deixa só as `n` primeiras fotos
function ajustarPagina(trecho: string, n: number): string {
  const ini = trecho.indexOf('<w:tbl>'), fimT = trecho.lastIndexOf('</w:tbl>') + '</w:tbl>'.length
  if (ini < 0) return trecho
  let tbl = trecho.slice(ini, fimT)
  // quadros sem foto: tira a imagem do modelo
  let k = 0
  tbl = tbl.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/g, d => (d.includes('r:embed=') && ++k > n) ? '' : d)
  // até 2 fotos: tira a segunda linha de quadros (linhas 3 e 4 da tabela)
  if (n <= 2) {
    const linhas = [...tbl.matchAll(/<w:tr[ >]/g)].map(m => m.index!)
    if (linhas.length === 4) tbl = tbl.slice(0, linhas[2]) + tbl.slice(tbl.lastIndexOf('</w:tr>') + '</w:tr>'.length)
  }
  return trecho.slice(0, ini) + tbl + trecho.slice(fimT)
}

export async function gerarRelatorioVistoria(d: DadosRelatorio): Promise<Blob> {
  const resp = await fetch('/relatorio-vistoria.docx')
  if (!resp.ok) throw new Error('Modelo do relatório não encontrado no servidor.')
  const zip = await JSZip.loadAsync(await resp.arrayBuffer())
  const caminho = 'word/document.xml'
  let xml = await zip.file(caminho)!.async('string')

  const fotos = d.fotos.slice(0, MAX_FOTOS_RELATORIO)
  // O modelo traz 2 páginas de anexo (8 fotos). Com mais fotos, copia a 2ª página quantas vezes precisar,
  // cada cópia com imagens e legendas próprias ({leg9}…, marcador {{ANEXO3_INI}}…).
  const paginas = Math.max(2, Math.ceil(fotos.length / 4))
  if (paginas > 2) {
    const pb = inicioP(xml, xml.indexOf('<w:t>{{ANEXO2_INI}}</w:t>'))
    const pc = inicioP(xml, xml.indexOf('<w:t>{{ANEXO_FIM}}</w:t>'))
    const modelo = xml.slice(pb, pc)
    const relsPath = 'word/_rels/document.xml.rels'
    let rels = await zip.file(relsPath)!.async('string')
    const vazia = await zip.file('word/media/v2_image4.jpeg')!.async('uint8array')
    let extra = ''
    for (let p = 2; p < paginas; p++) {
      let pg = modelo.replace('{{ANEXO2_INI}}', `{{ANEXO${p + 1}_INI}}`)
      for (let j = 0; j < 4; j++) {
        const id = `rId${5000 + p * 10 + j}`
        pg = pg.replace(`{leg${5 + j}}`, `{leg${p * 4 + 1 + j}}`).split(`r:embed="rId${912 + j}"`).join(`r:embed="${id}"`)
        rels = rels.replace('</Relationships>', `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/anexo_p${p}_${j}.jpeg"/></Relationships>`)
        zip.file(`word/media/anexo_p${p}_${j}.jpeg`, vazia)
      }
      // ids de desenho únicos em cada cópia
      pg = pg.replace(/<wp:docPr id="(\d+)"/g, (_m, n: string) => `<wp:docPr id="${Number(n) + p * 1000}"`)
      extra += pg
    }
    zip.file(relsPath, rels)
    xml = xml.slice(0, pc) + extra + xml.slice(pc)
  }
  const [ano, mes, dia] = d.dataEmissao.split('-')
  // solicitante e ocorrência podem ocupar mais de uma linha no quadro do topo
  const emLinhas = (rotulo: string, v: string) =>
    quebrarTopo(rotulo, v).map(esc).join('</w:t><w:br/><w:t xml:space="preserve">')
  xml = xml.replace('{solicitante}', () => emLinhas('SOLICITANTE: ', d.solicitante)).replace('{ocorrencia}', () => emLinhas('OCORRÊNCIA: ', d.ocorrencia))
  const valores: Record<string, string> = {
    numero: d.numero,
    visto_nome: d.visto.nome,
    visto_cargo: d.visto.cargo,
    visto_decreto: d.visto.decreto,
    data_extenso: `${dia} de ${MESES[Number(mes) - 1]} de ${ano}`,
  }
  for (let k = 1; k <= paginas * 4; k++) {
    const f = fotos[k - 1]
    valores[`leg${k}`] = f ? `Foto ${String(k).padStart(2, '0')} – ${f.legenda.trim()}` : ''
  }
  xml = xml.replace(/\{(\w+)\}/g, (tag, chave: string) => chave in valores ? esc(valores[chave]) : tag)

  xml = trocarParagrafo(xml, '{{IDENT}}', [linhasRotuladas(d.identificacao)])
  xml = trocarParagrafo(xml, '{{OBJETO}}', d.objeto.map(runsMarcados))
  xml = trocarParagrafo(xml, '{{SITUACAO}}', d.situacao.map(runsMarcados))
  xml = trocarParagrafo(xml, '{{RECOMENDACOES}}', [
    run('Recomenda-se:'),
    ...d.recomendacoes.map((t, i) => run(`${i + 1}. `) + runsMarcados(t)),
  ])
  xml = trocarParagrafo(xml, '{{CONCLUSAO}}', d.conclusao.map(runsMarcados))
  const titulo = d.assinantes.length > 1 ? 'Responsáveis pela Vistoria:' : 'Responsável pela Vistoria:'
  xml = trocarParagrafo(xml, '{{RESPONSAVEIS}}', [
    run(titulo, true) + quebra + d.assinantes.map(s => run(`${s.nome} – ${s.cargoAssinatura1} / ${s.cargoAssinatura2}`)).join(quebra),
  ])
  {
    const i = xml.indexOf('<w:t>{{ASSINATURAS}}</w:t>')
    xml = xml.slice(0, inicioP(xml, i)) + tabelaAssinaturas(d.assinantes) + xml.slice(fim(xml, i))
  }

  // ---------- Anexo de fotos ----------
  const iIni = xml.indexOf('<w:t>{{ANEXO_INI}}</w:t>')
  const iFim = xml.indexOf('<w:t>{{ANEXO_FIM}}</w:t>')
  if (fotos.length === 0) {
    xml = xml.slice(0, inicioP(xml, iIni)) + xml.slice(fim(xml, iFim))
  } else {
    // imagens dos quadros, na ordem do documento (página 1: fotos 1-4; página 2: fotos 5-8)
    const ids = [...xml.slice(iIni, iFim).matchAll(/r:embed="(rId\d+)"/g)].map(m => m[1])
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    fotos.forEach((f, k) => {
      const alvo = rels.match(new RegExp(`Id="${ids[k]}"[^>]*Target="([^"]+)"`))?.[1]
      if (alvo) zip.file(`word/${alvo}`, f.bytes)
    })
    // página k = do marcador da página k até o da seguinte (o último vai até o ANEXO_FIM)
    const marca = (k: number) => k === 0 ? '{{ANEXO_INI}}' : `{{ANEXO${k + 1}_INI}}`
    const ini = Array.from({ length: paginas }, (_, k) => inicioP(xml, xml.indexOf(`<w:t>${marca(k)}</w:t>`)))
    const pc = inicioP(xml, xml.indexOf('<w:t>{{ANEXO_FIM}}</w:t>'))
    // legendas à esquerda e fotos sem o corte herdado do modelo (evita imagem esticada)
    const limpar = (s: string) => s.replace(/<w:jc w:val="(both|distribute)"\/>/g, '<w:jc w:val="left"/>').replace(/<a:srcRect [^>]*\/>/g, '<a:srcRect/>')
    const usadas = Math.ceil(fotos.length / 4)
    const pags = ini.slice(0, usadas).map((a, k) =>
      limpar(ajustarPagina(xml.slice(a, k + 1 < paginas ? ini[k + 1] : pc), Math.min(fotos.length - k * 4, 4))))
    xml = xml.slice(0, ini[0]) + pags.join('') + xml.slice(pc)
    for (let k = 0; k < usadas; k++) xml = trocarParagrafo(xml, marca(k), [`<w:r><w:br w:type="page"/></w:r>`])
    xml = trocarParagrafo(xml, '{{ANEXO_FIM}}', [''])
  }

  if (xml.includes('{{')) throw new Error('Ficou campo sem preencher no relatório.')
  zip.file(caminho, xml)
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}

// 2026-11-10_ 120_RELATORIO_muro Aldenir.docx (mesmo jeito dos arquivos da pasta)
export function nomeArquivoRelatorio(dataEmissao: string, numero: string, resumo: string) {
  const num = numero.split('/')[0] || 'SN'
  const r = resumo.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50)
  return `${dataEmissao}_${num}_RELATORIO_${r || 'vistoria'}.docx`
}
