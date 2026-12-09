// Textos-base do Relatório Técnico de Vistoria (4 seções), no padrão dos relatórios 120, 125, 129 e 140/2026.
// A IA (botão ✨) depois reescreve no estilo dos laudos; estes textos garantem um ponto de partida sem inventar nada.

export interface Orgao {
  sigla: string        // 'OUTRO' para órgão digitado
  nome: string         // nome completo, como sai no relatório
  finalidade: string   // "para ..." padrão da recomendação
}

export const ORGAOS: Orgao[] = [
  { sigla: 'SEMIO', nome: 'Secretaria Municipal de Infraestrutura e Obras – SEMIO',
    finalidade: 'para avaliação técnica e adoção das providências cabíveis' },
  { sigla: 'SEMASC', nome: 'Secretaria Municipal de Assistência Social e da Cidadania – SEMASC',
    finalidade: 'para avaliação socioassistencial da família e verificação dos benefícios e auxílios eventualmente disponíveis' },
  { sigla: 'GABINETE', nome: 'Gabinete do Prefeito',
    finalidade: 'para conhecimento da ocorrência e avaliação das medidas de apoio institucional cabíveis' },
  { sigla: 'SEMMALP', nome: 'Secretaria Municipal de Meio Ambiente e Limpeza Pública – SEMMALP',
    finalidade: 'para avaliação e adoção das providências de sua competência' },
  { sigla: 'SAAE', nome: 'Serviço Autônomo de Água e Esgoto – SAAE',
    finalidade: 'para avaliação e correção das condições de abastecimento de água e esgotamento' },
  { sigla: 'AMAZONAS ENERGIA', nome: 'Amazonas Energia',
    finalidade: 'para avaliação da rede elétrica e adoção das medidas de segurança cabíveis' },
  { sigla: 'SEMED', nome: 'Secretaria Municipal de Educação – SEMED',
    finalidade: 'para conhecimento e adoção das providências de sua competência' },
  { sigla: 'CBMAM', nome: 'Corpo de Bombeiros Militar do Amazonas – CBMAM',
    finalidade: 'para conhecimento e adoção das providências de sua competência' },
  { sigla: 'DEFENSORIA', nome: 'Defensoria Pública do Estado do Amazonas',
    finalidade: 'para conhecimento e adoção das providências de sua competência' },
  { sigla: 'PGM', nome: 'Procuradoria-Geral do Município – PGM',
    finalidade: 'para conhecimento e adoção das providências de sua competência' },
]

export interface OrgaoEscolhido { sigla: string; nome?: string }

export const FINALIDADE_OUTRO = 'para conhecimento e adoção das providências de sua competência'

export function nomeOrgao(o: OrgaoEscolhido): string {
  if (o.sigla === 'OUTRO') return (o.nome || '').trim()
  return ORGAOS.find(x => x.sigla === o.sigla)?.nome || o.sigla
}

// "Secretaria ... – SEMIO" -> "SEMIO"; "Gabinete do Prefeito" -> "Gabinete do Prefeito"
export function nomeCurto(o: OrgaoEscolhido): string {
  const n = nomeOrgao(o)
  const m = n.match(/–\s*([A-ZÀ-Ú]{3,})$/)
  return m ? m[1] : n
}

// "à Secretaria", "à Procuradoria", "ao Gabinete", "ao Corpo de Bombeiros"... (vale também para órgão digitado em "Outro")
const FEMININOS = /^(Secretaria|Defensoria|Procuradoria|Promotoria|Prefeitura|Câmara|Camara|Polícia|Policia|Guarda|Coordenadoria|Superintendência|Superintendencia|Diretoria|Gerência|Gerencia|Agência|Agencia|Companhia|Fundação|Fundacao|Delegacia|Receita|Justiça|Justica|Vara|Comarca|Defesa Civil|Amazonas Energia|Assembleia|Ouvidoria|Controladoria|Unidade|Escola|Universidade)\b/i
export const artigo = (nome: string) => FEMININOS.test(nome.trim()) ? 'à' : 'ao'

export function listaNatural(itens: string[]): string {
  if (itens.length <= 1) return itens[0] || ''
  return itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]
}

export interface DadosVistoria {
  ocorrencia: string
  endereco: string
  bairro: string
  municipio: string
  documento?: string   // vistoria pedida por órgão: "Ofício nº 722/2026 – PGM"
  orgao?: string       // "Procuradoria-Geral do Município – PGM"
  iminente?: boolean   // risco iminente marcado no app
  locais?: LocalTexto[] // vários endereços no mesmo protocolo (2 ou mais)
}

export interface LocalTexto { endereco: string; bairro: string }

// "Rua: José Luciano Alves" -> "Rua José Luciano Alves"
export const limparEndereco = (e: string) =>
  e.trim().replace(/^(Rua|R\.|Avenida|Av\.?|Travessa|Tv\.?|Beco|Estrada|Ramal|Rodovia|Alameda|Comunidade|Lago)\s*:\s*/i, '$1 ')

// "Rua Tupebas,  1567" / "Rua Tupebas n 1567" -> "Rua Tupebas, nº 1567" (só quando o número vem depois de vírgula ou de "n"/"nº")
export const padronizarEndereco = (e: string) =>
  limparEndereco(e).replace(/\s+/g, ' ')
    .replace(/,\s*(?:n[º°o]?\.?\s*)?(\d+[A-Za-z]?)\s*$/i, ', nº $1')
    .replace(/\s+n[º°o]?\.?\s*(\d+[A-Za-z]?)\s*$/i, ', nº $1')
    .replace(/,\s*,/g, ',')

const local = (d: DadosVistoria) =>
  [padronizarEndereco(d.endereco), d.bairro.trim() && `bairro ${d.bairro.trim()}`, d.municipio.trim()].filter(Boolean).join(', ')

// "situado na Rua ...", "situado no Beco ...", "situado em Tefé/AM" (o que não for logradouro conhecido)
const NA = /^(Rua|Avenida|Av\.|Travessa|Tv\.|Estrada|Rodovia|Alameda|Comunidade|Praça|Vila|Ponte|Escola|Creche)\b/i
const NO = /^(Beco|Ramal|Lago|Igarapé|Conjunto|Loteamento|Residencial|Porto)\b/i
const situadoEm = (l: string) => NA.test(l) ? `na ${l}` : NO.test(l) ? `no ${l}` : `em ${l}`

// "no local situado na Rua X, nº 1, bairro Centro, Tefé/AM" ou, com vários endereços,
// "nos imóveis situados na Rua A, nº 1, bairro Centro; e na Rua B, nº 2, bairro Centro, Tefé/AM"
function ondeFica(d: DadosVistoria): string {
  const ls = (d.locais || []).filter(l => l.endereco.trim())
  if (ls.length > 1) {
    const partes = ls.map(l => situadoEm([padronizarEndereco(l.endereco), l.bairro.trim() && `bairro ${l.bairro.trim()}`].filter(Boolean).join(', ')))
    const lista = partes.slice(0, -1).join('; ') + '; e ' + partes[partes.length - 1]
    return `nos imóveis situados ${lista}${d.municipio.trim() ? `, ${d.municipio.trim()}` : ''}`
  }
  return `no local situado ${local(d) ? situadoEm(local(d)) : 'em [endereço]'}`
}

// Ocorrência no meio da frase: "MURO CAIU" -> "muro caiu"; "Ponte Vila Nova" fica como está (só a 1ª letra cai)
function ocorrenciaNaFrase(oc: string): string {
  const t = oc.trim()
  if (!t) return ''
  const letras = t.replace(/[^A-Za-zÀ-ú]/g, '')
  if (letras && letras === letras.toUpperCase()) return t.toLowerCase().replace(/\bn[º°o]\b/g, 'nº')
  return /^[A-ZÀ-Ú][a-zà-ú]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t
}

export function textoObjeto(d: DadosVistoria): string {
  const oc = ocorrenciaNaFrase(d.ocorrencia)
  const doc = (d.documento || '').trim(), org = (d.orgao || '').trim()
  const fem = artigo(org) === 'à'
  const aoDoc = /^(Not[íi]cia|Notifica|Requisi|Solicita|Carta|Comunica|Den[úu]ncia|Portaria|Recomenda)/i.test(doc) ? 'à' : 'ao'
  const atendimento = doc
    ? `, em atendimento ${aoDoc} ${doc}${org && !doc.includes(org) ? `, encaminhad${aoDoc === 'à' ? 'a' : 'o'} ${fem ? 'pela' : 'pelo'} ${org}` : ''}`
    : org ? `, a pedido ${fem ? 'da' : 'do'} ${org}` : ''
  return `O presente Relatório Técnico de Vistoria tem por finalidade registrar e avaliar a ocorrência de ${oc || '[descreva a ocorrência]'} ` +
    `${ondeFica(d)}${atendimento}, bem como subsidiar os encaminhamentos necessários.`
}

// Medidas de proteção imediata (vêm antes dos encaminhamentos e entram na Conclusão)
const URGENTE = /^(desocupa|interdi|isolamento|evacua|remo[cç][aã]o d[ao]s? (moradores|fam)|retirada d[ao]s? (moradores|fam)|abandono)/i

// "Desocupação do imóvel." -> "Desocupação do imóvel" (uma por linha, sem número nem ponto)
export function medidasDigitadas(outrasMedidas: string): string[] {
  return outrasMedidas.split('\n').map(l => l.trim().replace(/^\d+[.)-]\s*/, '').replace(/[.;]+$/, '').trim()).filter(Boolean)
    .map(s => s.charAt(0).toUpperCase() + s.slice(1))
}

// Medidas de proteção imediata primeiro; depois cada órgão vira um item numerado; depois as demais medidas.
export function itensRecomendacao(orgaos: OrgaoEscolhido[], outrasMedidas: string, iminente = false): string[] {
  const medidas = medidasDigitadas(outrasMedidas)
  const urgentes = medidas.filter(m => URGENTE.test(m))
    .map(m => iminente && !/risco/i.test(m) ? `${m}, em razão do risco iminente.` : `${m}.`)
  const itens = orgaos.filter(o => nomeOrgao(o)).map(o => {
    const nome = nomeOrgao(o)
    const fin = o.sigla === 'OUTRO' ? FINALIDADE_OUTRO : (ORGAOS.find(x => x.sigla === o.sigla)?.finalidade || FINALIDADE_OUTRO)
    return `Encaminhamento ${artigo(nome)} ${nome}, ${fin}.`
  })
  for (const m of medidas) if (!URGENTE.test(m)) itens.push(m + '.')
  return [...urgentes, ...itens]
}

export function textoRecomendacoes(orgaos: OrgaoEscolhido[], outrasMedidas: string, iminente = false): string {
  return itensRecomendacao(orgaos, outrasMedidas, iminente).map((t, i) => `${i + 1}. ${t}`).join('\n')
}

// "Desocupação do imóvel" -> "a desocupação do imóvel"; "Isolamento da área" -> "o isolamento da área"
function comArtigo(m: string): string {
  const p = m.split(/\s+/)[0].toLowerCase()
  const a = /(ção|são|dade|gem|ura|a)$/.test(p) ? 'a' : 'o'
  return `${a} ${m.charAt(0).toLowerCase()}${m.slice(1)}`
}

// Último parágrafo da Conclusão: medidas recomendadas (as de proteção imediata primeiro) e para quem o relatório é encaminhado
export function paragrafoEncaminhamento(orgaos: OrgaoEscolhido[], outrasMedidas = '', iminente = false): string {
  const destinos = orgaos.filter(o => nomeOrgao(o)).map(o => `${artigo(nomeOrgao(o))} ${nomeCurto(o)}`)
  const ms = medidasDigitadas(outrasMedidas)
  const medidas = [...ms.filter(m => URGENTE.test(m)), ...ms.filter(m => !URGENTE.test(m))].map(comArtigo)
  const inicio = `Dessa forma, ${iminente && ms.some(m => URGENTE.test(m)) ? 'diante do risco iminente, ' : ''}recomenda-se `
  if (!destinos.length) return medidas.length
    ? `${inicio}${listaNatural(medidas)}.`
    : 'Dessa forma, o presente relatório é emitido para fins de registro e adoção das providências cabíveis.'
  const enc = `o encaminhamento do presente relatório ${listaNatural(destinos)}, para conhecimento, avaliação e providências de ${destinos.length > 1 ? 'suas respectivas competências' : 'sua competência'}.`
  return inicio + listaNatural([...medidas, enc])
}

export function textoConclusao(d: DadosVistoria, orgaos: OrgaoEscolhido[], outrasMedidas = ''): string {
  const oc = ocorrenciaNaFrase(d.ocorrencia)
  const p1 = `A vistoria registrou a ocorrência de ${oc || '[ocorrência]'} ${ondeFica(d)}, conforme descrito neste relatório.`
  return `${p1}\n\n${paragrafoEncaminhamento(orgaos, outrasMedidas, d.iminente)}`
}

// Órgãos marcados que a Conclusão não cita (pela sigla ou pelo nome curto)
export function orgaosForaDaConclusao(conclusao: string, orgaos: OrgaoEscolhido[]): string[] {
  const t = conclusao.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return orgaos.filter(o => nomeOrgao(o)).map(o => nomeCurto(o))
    .filter(n => !t.includes(n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()))
}

// "120/2026" ou "120" -> "120/2026"
export function numeroRelatorio(numero: string, ano = new Date().getFullYear()): string {
  const m = (numero || '').trim().match(/^0*(\d{1,4})(?:\s*\/\s*(\d{4}))?$/)
  return m ? `${m[1].padStart(3, '0')}/${m[2] || ano}` : (numero || 'S/N').trim()
}

export const paragrafos = (t: string) => t.split(/\n\s*\n/).map(s => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)

// Tipo escolhido no aplicativo -> como a ocorrência entra na frase do relatório
const FRASE_TIPO: Record<string, string> = {
  'Edificação (dano estrutural)': 'danos estruturais em edificação',
  'Muro': 'danos em muro',
  'Barranco / erosão / terras caídas': 'erosão e desbarrancamento (terras caídas)',
  'Incêndio': 'incêndio',
  'Chuvas intensas / alagamento': 'alagamento decorrente de chuvas intensas',
  'Vendaval / destelhamento': 'destelhamento decorrente de vendaval',
  'Cheia / enchente': 'cheia',
  'Ponte / passarela': 'comprometimento de ponte/passarela',
  'Árvore': 'árvore com risco de queda',
  'Rede elétrica / poste': 'risco envolvendo a rede elétrica',
  'Espaço público (escola, creche, praça)': 'riscos em espaço público',
  'Instalação temporária (parquinho, circo, evento)': 'instalação temporária (parque de diversões, circo ou evento)',
}
export const fraseDoTipo = (tipo: string) => FRASE_TIPO[tipo] || tipo
