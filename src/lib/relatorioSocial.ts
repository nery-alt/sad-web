// Gera o Relatório Social da Assistência Social em Word. Usa o mesmo modelo oficial do relatório de vistoria
// (/relatorio-vistoria.docx: cabeçalho, rodapé, marca d'água, VISTO e anexo de fotos) e troca os títulos e as seções.
// O texto sai como RASCUNHO montado com os dados da ficha de atendimento. O que for opcional e estiver vazio simplesmente
// não aparece no documento; o que for indispensável fica entre [[colchetes]] só na tela (o modal avisa em vermelho e trava
// o botão), e o Word nunca é gerado com pendência. Sem data de visita na ficha, o relatório sai como "Atendimento social".
import JSZip from 'jszip'
import { quebrarTopo } from './relatorioVistoria'
import { esc, trocarParagrafo, tabelaAssinaturas, type Visto, type FotoLaudo } from './laudoAlvara'
import type { Servidor } from './requerimentoAlvara'
import { blocoConsentimento } from './consentimento'
import { montarAnexoDocumentos, type DocumentoRel } from './documentosFamilia'

export { VISTOS } from './laudoAlvara'

// Quem assina o Relatório Social. O CRESS é da assistente social; o auxiliar só leva o registro dele se tiver.
export const SIGNATARIOS_SOCIAL: Servidor[] = [
  {
    id: 'barbara', nome: 'Bárbara Ketlen de Almeida Macário', cargoTecnico: 'Assistente Social',
    cargoAssinatura1: 'Assistente Social', cargoAssinatura2: 'CRESS 12143 – 15ª Região',
  },
  {
    id: 'odailson', nome: 'Odailson Bastos Magalhães', cargoTecnico: 'Auxiliar de Serviço Social',
    cargoAssinatura1: 'Auxiliar de Serviço Social', cargoAssinatura2: 'Setor de Assistência Social',
  },
]

// ---------- Dados que o relatório lê da ficha (as telas passam os registros inteiros; só estes campos importam) ----------
export interface AtendimentoSocial {
  id?: number
  protocolo: string | null
  evento: string
  cobrade: string | null
  data_visita: string | null
  data_ocorrencia: string | null
  hora_ocorrencia: string | null
  resp_nome: string
  resp_cpf: string | null
  resp_rg: string | null
  resp_telefone: string | null
  resp_nascimento: string | null
  resp_parentesco: string | null
  endereco: string | null
  ponto_referencia: string | null
  bairro_comunidade: string | null
  tem_idoso: boolean
  tem_gestante_lactante: boolean
  tem_pcd: boolean
  danos: string[] | null
  solicitacoes: string[] | null
  comodos: number | null
  energia: string | null
  agua: string | null
  saneamento: string | null
  vulnerabilidade: 'baixa' | 'media' | 'alta' | null
  area_app: boolean | null
  acomp_psicossocial: boolean | null
  nasf: boolean | null
  observacoes: string | null
  tipificacao: string[] | null
  tipificacao_outros: string | null
  area_afetada: string | null
  tipo_imovel: string | null
  tipo_residencia: string | null
  tipo_residencia_outros: string | null
  propriedade: string | null
  abrigo: string[] | null
  pessoas_afetadas: number | null
  familias_afetadas: number | null
  danos_materiais: string | null
  renda_familiar: number | null
  material_solicitado: string | null
  relato?: string | null
}
export interface MembroSocial { nome: string; parentesco: string | null; nascimento: string | null; cpf: string | null; rg: string | null }
export interface EntregaSocial { item: string; quantidade: number; data_entrega: string | null }
export interface GrupoSocial { tipo: string; nome: string | null; detalhe: string | null }   // idoso | gestante | lactante | pcd
export interface EncaminhamentoSocial { orgao: string; tipo: 'emergencial' | 'permanente'; obs: string | null }

export interface SecaoSocial { titulo: string; texto: string }   // texto: um parágrafo por linha; "• " abre marcador

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const dataExtenso = (iso: string | null | undefined, vazio = ''): string => {
  if (!iso) return vazio
  const [a, m, d] = iso.split('-')
  return `${d} de ${MESES[Number(m) - 1]} de ${a}`
}
const dataCurta = (iso: string | null | undefined) => iso ? iso.split('-').reverse().join('/') : ''
const faltou = (o: string) => `[[${o}]]`
const lista = (xs: string[]) => xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const reais = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

// Compara textos sem acento, caixa ou pontuação (para não repetir "Comunidade X" duas vezes)
const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const contem = (todo: string, parte: string) => !!sem(parte) && sem(todo).includes(sem(parte))
// endereço e bairro/comunidade, sem repetir um dentro do outro
function partesLocal(a: AtendimentoSocial): string[] {
  const p: string[] = []
  for (const t of [a.endereco, a.bairro_comunidade]) {
    const v = ajeitarEndereco((t || '').trim())
    if (v && !p.some(x => contem(x, v))) p.push(v)
  }
  return p
}
// "ao CRAS", "à SEMASC"
const FEMININOS = /^(semasc|semsa|semio|semiu|semmalp|apae|defensoria|policia|secretaria|prefeitura|procuradoria|delegacia|ouvidoria)\b/
const artigo = (o: string) => FEMININOS.test(sem(o)) ? 'à' : 'ao'
// "sim"/"não" digitados na ficha viram verdadeiro/falso; outro texto fica como veio
const simNao = (v: string | null): boolean | string | null => {
  const t = (v || '').trim()
  return !t ? null : /^n[aã]o\b/i.test(t) ? false : /^sim\b/i.test(t) ? true : t
}
const AUXILIO = /^aux[ií]lio/i

// ---------- Padronização do texto digitado na ficha ----------
// O que a equipe digita no campo (tudo em maiúsculas, sem acento, com erro de digitação) é arrumado só no relatório;
// a ficha continua guardada do jeito que foi digitada.
const sem0 = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const SIGLAS = new Set(['CRAS', 'CREAS', 'CAPS', 'SEMASC', 'SEMSA', 'SEMIO', 'SEMDCEP', 'SEMMALP', 'INSS', 'APAE', 'IFAM', 'SEBRAE', 'PGM', 'CPF', 'RG', 'CNH', 'APP', 'NASF', 'SUS', 'UBS', 'UPA', 'BPC', 'LOAS', 'AM', 'BR', 'TV', 'DVD', 'GLP', 'ONG'])
const PARTICULAS = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'em', 'na', 'no', 'nas', 'nos'])
// erros de digitação conhecidos (chave sem acento e em minúsculas)
const ERROS: Record<string, string> = {
  intens: 'itens', intem: 'item', impresora: 'impressora', impressoura: 'impressora', geladera: 'geladeira', televizao: 'televisão',
  esenciais: 'essenciais', esencial: 'essencial', caxa: 'caixa', guardaroupa: 'guarda-roupa', colchau: 'colchão', ventiladô: 'ventilador',
}
// palavras comuns digitadas sem acento
const ACENTOS: Record<string, string> = {
  agua: 'água', "d'agua": "d'água", colchao: 'colchão', colchoes: 'colchões', fogao: 'fogão', televisao: 'televisão', terreo: 'térreo',
  comodo: 'cômodo', comodos: 'cômodos', comoda: 'cômoda', familia: 'família', familias: 'famílias', crianca: 'criança', criancas: 'crianças',
  peca: 'peça', pecas: 'peças', residencia: 'residência', nao: 'não', tambem: 'também', ja: 'já', ate: 'até', documentacao: 'documentação',
  alimentacao: 'alimentação', saude: 'saúde', medicacao: 'medicação', habitacao: 'habitação', protecao: 'proteção', situacao: 'situação',
  solicitacao: 'solicitação', vestuario: 'vestuário', eletrodomesticos: 'eletrodomésticos', moveis: 'móveis', movel: 'móvel', lampada: 'lâmpada',
  maquina: 'máquina', botijao: 'botijão', inundacao: 'inundação', incendio: 'incêndio', construcao: 'construção', reconstrucao: 'reconstrução',
  eletrica: 'elétrica', basica: 'básica', basico: 'básico', necessarios: 'necessários', necessario: 'necessário', area: 'área', areas: 'áreas',
  numero: 'número', orgao: 'órgão', orgaos: 'órgãos', beneficio: 'benefício', beneficios: 'benefícios', sofa: 'sofá', aluminio: 'alumínio',
}
const TOKEN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu
const emMaiusculas = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase()
const capitalizar = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

function ajeitarPalavras(s: string, nomes: Set<string>, titulo: boolean): string {
  const letras = s.replace(/[^\p{L}]/gu, '')
  // linha digitada toda em maiúsculas: até o "O", "A" e "E" soltos viram minúsculos
  const gritando = letras.length >= 4 && letras.replace(/\P{Lu}/gu, '').length / letras.length >= 0.7
  return s.replace(TOKEN, (w, pos: number) => {
    if (/\d/.test(w)) return w
    if (w.length === 1) return gritando && !titulo && 'AOE'.includes(w) ? w.toLowerCase() : w
    const k = sem0(w).replace('’', "'")
    if (k === 'semiu') return 'SEMIO'                                              // a sigla da Secretaria de Obras é SEMIO
    if (SIGLAS.has(k.toUpperCase())) return k.toUpperCase()
    if (emMaiusculas(w) && /^[IVXLC]+$/.test(w)) return w                       // algarismo romano (CRAS I)
    let base = w
    const troca = ERROS[k] ?? (ACENTOS[k] && w.toLowerCase() === k ? ACENTOS[k] : undefined)
    if (troca) base = w.charAt(0) === w.charAt(0).toUpperCase() && w.charAt(0) !== w.charAt(0).toLowerCase() && !emMaiusculas(w) ? capitalizar(troca) : troca
    if (!emMaiusculas(w)) return base
    base = base.toLowerCase()
    if (nomes.has(k)) return capitalizar(base)                                  // nome de pessoa da ficha
    if (titulo) return PARTICULAS.has(k) && pos > 0 ? base : capitalizar(base)
    return base
  })
}

function ajeitarLinha(s: string, nomes: Set<string>, titulo: boolean): string {
  let t = s.replace(/[`´]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim()
  t = ajeitarPalavras(t, nomes, titulo)
  t = t.replace(/\bguarda[\s-]roupa\b/gi, 'guarda-roupa').replace(/\b(seu|sua)\s+vestu[aá]rios\b/gi, '$1 vestuário')
    .replace(/\bgabinete do prefeito\b/gi, 'Gabinete do Prefeito').replace(/\bdefesa civil\b/gi, 'Defesa Civil')
  if (!titulo) t = t.replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_m, a: string, b: string) => a + b.toUpperCase()).replace(/([.!?]\s+)(\p{Ll})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
  else t = t.replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_m, a: string, b: string) => a + b.toUpperCase())
  return t
}
const conjuntoNomes = (nomes: string[]) => new Set(nomes.flatMap(n => n.split(/\s+/)).map(sem0).filter(p => p.length > 2 && !PARTICULAS.has(p)))
// texto livre (uma ou várias linhas): frases com inicial maiúscula, sem GRITAR
export function ajeitarTexto(texto: string, nomes: string[] = []): string {
  const N = conjuntoNomes(nomes)
  return texto.split('\n').map(l => ajeitarLinha(l, N, false)).filter(Boolean).join('\n')
}
// endereço, bairro, comunidade: cada palavra com inicial maiúscula (de, do, da... ficam minúsculas)
export const ajeitarEndereco = (texto: string) => ajeitarLinha(texto, new Set(), true)
// "01. GELADEIRA" -> "01 geladeira"; sem repetir a mesma linha
function ajeitarLista(texto: string, nomes: string[]): string[] {
  const N = conjuntoNomes(nomes), vistos = new Set<string>(), r: string[] = []
  for (const bruta of texto.split('\n')) {
    const l = ajeitarLinha(bruta.trim().replace(/^[-•]\s*/, '').replace(/^(\d+)\s*[.)\-–]\s*/, '$1 ').replace(/[.,;]+$/, ''), N, false)
    const k = sem(l)
    if (l && !vistos.has(k)) { vistos.add(k); r.push(l) }
  }
  return r
}
// o item da solicitação já está dito (com quantidade) no "material solicitado"?
function jaDito(todo: string, item: string): boolean {
  const t = sem(todo), i = sem(item)
  return !!i && t.includes(i.slice(0, Math.max(5, i.length - 2)))
}
// (97) 98416-5195 — só mexe quando o número tem 10 ou 11 dígitos; do contrário fica como foi digitado
export function formatarTelefone(t: string | null | undefined): string {
  const bruto = (t || '').trim()
  const d = bruto.replace(/\D/g, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return bruto
}
const comPonto = (s: string) => { const t = s.trim().replace(/[,;]+$/, ''); return !t ? '' : /[.!?:]$/.test(t) ? t : t + '.' }

const TIPIF: Record<string, string> = { deslizamento: 'deslizamento', tempestade: 'tempestade', incendio: 'incêndio', alagamento: 'alagamento' }
const RESID: Record<string, string> = { alvenaria: 'alvenaria', madeira: 'madeira', misto: 'material misto (alvenaria e madeira)', barro: 'barro' }
const PROP: Record<string, string> = { propria: 'de propriedade da família', cedida: 'cedido', alugada: 'alugado' }

// ---------- Rascunho ----------
export function montarRascunho(a: AtendimentoSocial, membros: MembroSocial[], entregas: EntregaSocial[], encs: EncaminhamentoSocial[], grupos: GrupoSocial[] = []): SecaoSocial[] {
  const nomesFicha = [a.resp_nome, ...membros.map(m => m.nome), ...grupos.map(g => g.nome || '')].filter(Boolean)
  const aj = (t: string) => ajeitarTexto(t, nomesFicha)
  // 1. Identificação da ocorrência
  const tip = (a.tipificacao || []).map(t => t === 'outros' ? aj((a.tipificacao_outros || '').trim()) : TIPIF[t]).filter(Boolean)
  const fato = tip.length ? lista(tip) : (a.evento || '').trim() ? minuscula(aj(a.evento.trim())) : faltou('informar o evento')
  const local = partesLocal(a).join(', ')
  const zona = a.area_afetada === 'urbana' ? 'zona urbana' : a.area_afetada === 'rural' ? 'zona rural' : ''
  const quando = a.data_ocorrencia
    ? `ocorrido no dia ${dataExtenso(a.data_ocorrencia)}${a.hora_ocorrencia ? `, por volta das ${a.hora_ocorrencia.slice(0, 5).replace(':', 'h')}min` : ''}`
    : `ocorrido ${faltou('informar a data da ocorrência')}`
  const onde = [local ? `em ${local}` : '', zona ? `${zona} do município de Tefé/AM` : 'no município de Tefé/AM'].filter(Boolean).join(', ')
  const intro = `O presente Relatório Social tem por finalidade apresentar a análise da situação vivenciada por família atingida por ${fato}, ${quando}, ${onde}.`
  const casa: string[] = []
  const tipoRes = a.tipo_residencia === 'outros' ? aj((a.tipo_residencia_outros || '').trim()) : a.tipo_residencia ? RESID[a.tipo_residencia] : ''
  if (a.tipo_imovel || tipoRes || a.propriedade || a.comodos) {
    casa.push(`O imóvel é ${a.tipo_imovel === 'comercial' ? 'comercial' : 'residencial'}${tipoRes ? `, construído em ${tipoRes}` : ''}${a.propriedade ? `, ${PROP[a.propriedade]}` : ''}${a.comodos ? `, com ${plural(a.comodos, 'cômodo', 'cômodos')}` : ''}.`)
  }
  if (a.ponto_referencia && !contem(local, a.ponto_referencia)) casa.push(`Ponto de referência: ${comPonto(ajeitarEndereco(a.ponto_referencia.trim()))}`)
  // o que a equipe anotou nas observações da ficha (estado da casa etc.) é o que foi observado no local
  const observado = aj((a.observacoes || '').trim()).split('\n').map(comPonto).join('\n')
  const visita = a.data_visita ? `A visita domiciliar foi realizada no dia ${dataExtenso(a.data_visita)}, pela equipe técnica de Assistência Social, para levantamento da situação da família.` : ''
  const s1 = [intro, ...(visita ? [visita] : []), ...casa, ...(observado ? [observado] : [])]

  // 2. Descrição da situação
  const s2: string[] = []
  if ((a.danos || []).length) s2.push(`Foram constatados os seguintes danos: ${lista((a.danos || []).map(minuscula))}.`)
  if (a.pessoas_afetadas || a.familias_afetadas) {
    s2.push(`Foram afetadas ${[a.pessoas_afetadas ? plural(a.pessoas_afetadas, 'pessoa', 'pessoas') : '', a.familias_afetadas ? plural(a.familias_afetadas, 'família', 'famílias') : ''].filter(Boolean).join(', de ')}.`)
  }
  const abr = (a.abrigo || []).map(x => x === 'desabrigados' ? 'desabrigada' : 'desalojada')
  if (abr.length) s2.push(`A família encontra-se ${lista(abr)}.`)
  const perdas = ajeitarLista(a.danos_materiais || '', nomesFicha)
  if (perdas.length) s2.push('Descrição das perdas materiais:', ...perdas.map(x => `• ${x}`))
  // título "RELATÓRIO SOCIAL" colado no começo do relato não faz parte do relato
  const relatoBruto = (a.relato || '').split('\n').filter(l => !/^\s*relat[óo]rio\s+social\s*[.:]?\s*$/i.test(l)).join('\n')
  const relato = aj(relatoBruto.trim()).split('\n').map(comPonto).join('\n')
  const relatoLinhas = relato ? relato.split('\n') : []
  if (relatoLinhas.length === 1) s2.push(`Segundo relato do(a) responsável familiar: ${minuscula(relato)}`)
  else if (relato) s2.push(`Segundo relato do(a) responsável familiar:\n${relato}`)

  // 3. Condições socioeconômicas
  const s3: string[] = []
  // a situação de renda (sem renda, valor e fonte) é sempre citada e fica a critério da assistente social: enquanto ela não
  // escrever (trocando o trecho entre [[ ]]), o modal avisa e o Word não sai. Zero na ficha não distingue "sem renda" de "não informada".
  s3.push(Number(a.renda_familiar) > 0
    ? `Durante a avaliação social, constatou-se que a família possui renda mensal aproximada de ${reais(Number(a.renda_familiar))}, proveniente de ${faltou('informar a fonte da renda')}.`
    : `Renda familiar: ${faltou('informar a situação de renda: sem renda, ou valor e fonte da renda')}.`)
  // nem sempre dá para cadastrar todos no local: vale o maior entre as pessoas afetadas informadas e as cadastradas
  const nucleo = Math.max(Number(a.pessoas_afetadas) || 0, membros.length + 1)
  s3.push(`O núcleo familiar é composto por ${plural(nucleo, 'pessoa', 'pessoas')}.`)
  const pos: string[] = [], neg: string[] = [], outros: string[] = []
  for (const [nome, v] of [['energia elétrica', a.energia], ['abastecimento de água', a.agua], ['saneamento básico', a.saneamento]] as const) {
    const r = simNao(v)
    if (r === true) pos.push(nome)
    else if (r === false) neg.push(nome)
    else if (r) outros.push(`apresenta ${nome}: ${r}`)
  }
  const nem = (xs: string[]) => xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} nem ${xs[xs.length - 1]}`
  const infra = [
    [pos.length ? `possui ${lista(pos)}` : '', neg.length ? `não possui ${nem(neg)}` : ''].filter(Boolean).join(', mas '),
    ...outros,
  ].filter(Boolean)
  if (infra.length) s3.push(`Quanto à infraestrutura, a residência ${infra.join('; ')}.`)
  const ROTULO_GRUPO: Record<string, string> = { idoso: 'idoso', gestante: 'gestante', lactante: 'lactante', pcd: 'pessoa com deficiência' }
  const prioritarios = grupos.map(g => {
    const nome = (g.nome || '').trim(), det = ajeitarTexto((g.detalhe || '').trim(), nomesFicha).replace(/\.$/, '')
    return `${ROTULO_GRUPO[g.tipo] || g.tipo}${nome ? ' ' + nome.toUpperCase() : ''}${det ? ` (${det})` : ''}`
  })
  // fichas antigas só têm as marcações simples
  const marcas = [a.tem_idoso ? 'idoso' : '', a.tem_gestante_lactante ? 'gestante ou lactante' : '', a.tem_pcd ? 'pessoa com deficiência' : ''].filter(Boolean)
  if (prioritarios.length) s3.push(`Há na residência: ${lista(prioritarios)}.`)
  else if (marcas.length) s3.push(`Há na residência: ${lista(marcas)}.`)

  // 4. Análise social e vulnerabilidades
  const s4: string[] = []
  if (a.vulnerabilidade) s4.push(`Constatou-se grau de vulnerabilidade social ${a.vulnerabilidade === 'media' ? 'médio' : a.vulnerabilidade}.`)
  if (a.area_app) s4.push('A residência está localizada em Área de Preservação Permanente (APP).')
  if (a.acomp_psicossocial) s4.push('Identificou-se a necessidade de acompanhamento psicossocial da família.')
  if (a.nasf) s4.push('Foi indicada a avaliação do NASF.')
  // a análise técnica da assistente social é escrita por ela nesta seção (o modal mostra a orientação, que não vai para o papel)

  // 5. Medidas de proteção social
  const s5: string[] = []
  const sol = a.solicitacoes || []
  const materialTxt = aj((a.material_solicitado || '').trim()).replace(/\n+/g, '; ')
  const aluguel = sol.find(x => /aluguel/i.test(x))
  const auxilios = sol.filter(x => !/aluguel/i.test(x) && AUXILIO.test(x.trim())).map(minuscula)
  // o que já está no "material solicitado" (com quantidade) não repete na lista de solicitações
  const outras = sol.filter(x => !/aluguel/i.test(x) && !AUXILIO.test(x.trim()) && !jaDito(materialTxt, x)).map(minuscula)
  if (aluguel) s5.push('Recomenda-se a inclusão prioritária da família em programa de Aluguel Social, garantindo moradia provisória digna até a recuperação ou reconstrução da residência.')
  if (auxilios.length) s5.push(`Solicita-se a concessão ${auxilios.length === 1 ? 'do benefício eventual' : 'dos benefícios eventuais'}: ${lista(auxilios)}.`)
  if (outras.length) s5.push(`Solicita-se o atendimento emergencial com: ${lista(outras)}.`)
  if (materialTxt) s5.push(`Material solicitado: ${comPonto(materialTxt)}`)
  // item com data de entrega = entregue; sem data = ainda pendente
  const feitas = entregas.filter(e => e.data_entrega), pendentes = entregas.filter(e => !e.data_entrega)
  if (feitas.length) s5.push(`Já foram realizadas as seguintes entregas: ${feitas.map(e => `${aj(e.item)} (${e.quantidade}) em ${dataCurta(e.data_entrega)}`).join('; ')}.`)
  if (pendentes.length) s5.push(`Aguardam entrega: ${pendentes.map(e => `${aj(e.item)} (${e.quantidade})`).join('; ')}.`)
  const orgaoOk = (o: string) => o.trim().replace(/\bsemiu\b/gi, 'SEMIO')   // a sigla da Secretaria de Obras é SEMIO
  const orgaos = [...new Set(encs.map(e => orgaoOk(e.orgao)).filter(Boolean))]
  for (const e of encs.filter(x => (x.obs || '').trim())) {
    const o = orgaoOk(e.orgao), ob = aj((e.obs || '').trim()).replace(/\.$/, '')
    s5.push(sem(ob).startsWith(sem(o)) ? `Encaminhamento ${artigo(o)} ${ob}.` : `Encaminhamento ${artigo(o)} ${o}: ${ob}.`)
  }
  const destino = orgaos.length ? `${lista(orgaos.map(o => `${artigo(o)} ${o}`))}, ` : ''
  s5.push(`Este relatório é encaminhado, em caráter de urgência, ${destino}para ciência e adoção das providências cabíveis, em conformidade com a Lei nº 12.608/2012 e demais normativas aplicáveis à proteção e defesa dos cidadãos atingidos por desastres.`)

  return [
    { titulo: 'Identificação da Ocorrência', texto: s1.join('\n') },
    { titulo: 'Descrição da Situação', texto: s2.join('\n') },
    { titulo: 'Condições Socioeconômicas da Família', texto: s3.join('\n') },
    { titulo: 'Análise Social e Vulnerabilidades', texto: s4.join('\n') },
    { titulo: 'Medidas de Proteção Social Recomendadas', texto: s5.join('\n') },
  ]
}

// A linha do endereço corre ao lado do quadro do VISTO: passando de ~50 caracteres entra por baixo dele.
// Quebra em várias linhas (a primeira leva o rótulo em negrito).
function enderecoEmLinhas(endereco: string): string[] {
  if (!endereco) return [`**Endereço:** ${faltou('endereço')}.`]
  const [primeira, ...resto] = quebrarTopo('Endereço: ', endereco + '.')
  return [`**Endereço:** ${primeira}`, ...resto]
}

// Linhas da primeira página (missão, data, equipe e identificação da família). "" = linha em branco.
export function montarIdentificacao(a: AtendimentoSocial, membros: MembroSocial[], opc: { hora: string; equipe: Servidor[]; dataVisita: string | null }): string[] {
  const endereco = partesLocal(a).join(' – ')
  const nomesEquipe = opc.equipe.map(s => s.id === 'barbara' ? `Assistente Social ${s.nome}` : `Auxiliar de Serviço Social ${s.nome}`)
  // sem data de visita na ficha = atendimento feito na secretaria: nada de texto de visita, data ou hora
  const visitou = !!opc.dataVisita
  const equipe = visitou
    ? `A equipe técnica de Assistência Social da Secretaria Municipal de Defesa Civil e Patrimonial – SEMDCEP, composta por ${lista([...nomesEquipe, 'agentes da Defesa Civil'])}, estiveram no local realizando a visita domiciliar.`
    : `A equipe técnica de Assistência Social da Secretaria Municipal de Defesa Civil e Patrimonial – SEMDCEP, composta por ${lista(nomesEquipe)}, realizou o atendimento social.`
  const L: string[] = [
    visitou ? '**Missão:** Visitas da Equipe de Assistência Social na residência.' : '**Missão:** Atendimento social.',
    ...(visitou ? [`**Data:** ${dataExtenso(opc.dataVisita)}.`] : []),
    ...(visitou && opc.hora ? [`**Hora:** ${opc.hora}.`] : []),
    ...enderecoEmLinhas(endereco),
    '',
    '**EQUIPE DE ASSISTÊNCIA:**',
    equipe,
    '',
    '**I – Identificação da família:**',
    `• **Responsável familiar: ${a.resp_nome.trim().toUpperCase()}**`,
  ]
  const pessoa = (rg: string | null, cpf: string | null, dn: string | null) => {
    if (rg) L.push(`• RG: ${rg}`)
    if (cpf) L.push(`• CPF: ${cpf}`)
    if (dn) L.push(`• D.N: ${dataCurta(dn)}`)
  }
  pessoa(a.resp_rg, a.resp_cpf, a.resp_nascimento)
  for (const m of membros) {
    L.push('', `• **${(m.parentesco || 'Familiar').trim()}: ${m.nome.trim().toUpperCase()}**`)
    pessoa(m.rg, m.cpf, m.nascimento)
  }
  if (a.resp_telefone) L.push('', `**CONTATO:** ${formatarTelefone(a.resp_telefone)}`)
  return L
}

// O que ainda precisa ser completado (texto entre [[ ]]): o modal lista em vermelho e o Word só é gerado sem pendência
export function pendenciasSocial(...blocos: (string | string[])[]): string[] {
  return blocos.flat().flatMap(t => [...t.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]))
}

// ---------- Word ----------
const FONTE = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
const runX = (t: string, neg: boolean, amarelo: boolean) =>
  `<w:r><w:rPr>${FONTE}${neg ? '<w:b/><w:bCs/>' : ''}<w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/>${amarelo ? '<w:highlight w:val="yellow"/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`

// "texto **negrito** [[a completar]]" -> runs (o que está em [[ ]] sai amarelo, entre colchetes simples)
export function runsSocial(texto: string): string {
  return texto.split(/(\*\*[^*]+\*\*|\[\[[^\]]+\]\])/).filter(Boolean).map(p => {
    if (p.startsWith('**') && p.endsWith('**')) return runX(p.slice(2, -2), true, false)
    if (p.startsWith('[[') && p.endsWith(']]')) return runX(`[${p.slice(2, -2)}]`, false, true)
    return runX(p, false, false)
  }).join('')
}

type Estilo = 'corpo' | 'marcador' | 'linha' | 'titulo'
function paragrafo(texto: string, estilo: Estilo): string {
  const pPr: Record<Estilo, string> = {
    corpo: '<w:pPr><w:spacing w:before="0" w:after="120" w:line="276" w:lineRule="auto"/><w:ind w:firstLine="709"/><w:jc w:val="both"/></w:pPr>',
    marcador: '<w:pPr><w:spacing w:before="0" w:after="60" w:line="276" w:lineRule="auto"/><w:ind w:left="709" w:hanging="283"/><w:jc w:val="left"/></w:pPr>',
    linha: '<w:pPr><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>',
    titulo: '<w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="240" w:line="276" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>',
  }
  return `<w:p>${pPr[estilo]}${runsSocial(texto)}</w:p>`
}
// um parágrafo por linha; "• " ou "- " abre marcador
export function paragrafosDe(texto: string): string[] {
  return texto.split('\n').map(l => l.trim()).filter(Boolean).map(l =>
    /^[•-]\s+/.test(l) ? paragrafo('• ' + l.replace(/^[•-]\s+/, ''), 'marcador') : paragrafo(l, 'corpo'))
}

// Anexo de fotos: 2 por página, grandes (pedido da Secretaria de Assistência Social, para auditoria).
// Cada página do modelo tem uma tabela 2x2 de fotos pequenas; aqui ela vira uma coluna só com 2 fotos 4:3 empilhadas.
export const ASPECTO_FOTO_SOCIAL = 4 / 3
const FOTO_W = 4464000, FOTO_H = 3348000   // 12,4 x 9,3 cm
const COLUNA = 8358                         // largura da tabela em twips
const limparPagina = (s: string) => s.replace(/<w:jc w:val="(both|distribute)"\/>/g, '<w:jc w:val="left"/>').replace(/<a:srcRect [^>]*\/>/g, '<a:srcRect/>')

function paginaDeFotos(modelo: string, ids: string[], legendas: string[]): string {
  const t0 = modelo.indexOf('<w:tbl>'), t1 = modelo.lastIndexOf('</w:tbl>') + '</w:tbl>'.length
  if (t0 < 0) throw new Error('Modelo de relatório mudou: tabela de fotos não encontrada.')
  let tbl = limparPagina(modelo.slice(t0, t1))
  tbl = tbl.replace(/<w:gridCol w:w="\d+"\/><w:gridCol w:w="\d+"\/>/, `<w:gridCol w:w="${COLUNA}"/>`)
  // só a primeira coluna
  tbl = tbl.replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, row => {
    const cels = row.match(/<w:tc>[\s\S]*?<\/w:tc>/g)
    if (!cels) return row
    const ini = row.indexOf(cels[0]), fim = row.indexOf(cels[cels.length - 1]) + cels[cels.length - 1].length
    return row.slice(0, ini) + cels[0].replace(/<w:tcW w:w="\d+" w:type="dxa"\/>/, `<w:tcW w:w="${COLUNA}" w:type="dxa"/>`) + row.slice(fim)
  })
  const linhas = tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []
  if (linhas.length !== 4) throw new Error('Modelo de relatório mudou: tabela de fotos diferente do esperado.')
  if (ids.length === 1) tbl = tbl.replace(linhas[2] + linhas[3], '')
  let k = 0
  tbl = tbl.replace(/r:embed="rId\d+"/g, () => `r:embed="${ids[k++]}"`)
  tbl = tbl.replace(/cx="2545080" cy="2798445"/g, `cx="${FOTO_W}" cy="${FOTO_H}"`)
  let l = 0
  tbl = tbl.replace(/\{leg\d\}/g, () => esc(legendas[l++] ?? ''))
  // foto e legenda centralizadas
  tbl = tbl.replace(/<w:jc w:val="(left|both)"\/>/g, '<w:jc w:val="center"/>')
  tbl = tbl.replace(/<w:spacing w:after="0" w:line="276" w:lineRule="auto"\/><w:rPr>(?=(?:(?!<\/w:p>)[\s\S])*<w:drawing>)/g, '<w:spacing w:after="0" w:line="276" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr>')
  // a primeira linha do modelo (marcador) vira quebra de página
  const cabeca = modelo.slice(0, t0).replace(/^<w:p>[\s\S]*?<\/w:p>/, '<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
  return limparPagina(cabeca) + tbl + modelo.slice(t1)
}

// páginas repetidas do modelo ficam com identificadores próprios
function renumerar(pag: string, n: number): string {
  let a = 0, b = 0, c = 0
  return pag
    .replace(/w14:paraId="[0-9A-F]+"/g, () => `w14:paraId="${(0x30000000 + n * 1000 + a++).toString(16).toUpperCase().padStart(8, '0')}"`)
    .replace(/w14:textId="[0-9A-F]+"/g, () => `w14:textId="${(0x31000000 + n * 1000 + b++).toString(16).toUpperCase().padStart(8, '0')}"`)
    .replace(/<wp:docPr id="\d+"/g, () => `<wp:docPr id="${7000 + n * 100 + c++}"`)
    .replace(/<pic:cNvPr id="\d+"/g, () => `<pic:cNvPr id="${7500 + n * 100 + c++}"`)
    .replace(/o:spid="_x0000_s\d+"/g, `o:spid="_x0000_s${3000 + n}"`)
}

const fimP = (xml: string, i: number) => xml.indexOf('</w:p>', i) + '</w:p>'.length
const inicioP = (xml: string, i: number) => Math.max(xml.lastIndexOf('<w:p>', i), xml.lastIndexOf('<w:p ', i))

export interface DadosRelatorioSocial {
  numero: string            // "49/2026"
  solicitante: string
  ocorrencia: string
  identificacao: string[]   // de montarIdentificacao (ou ajustado)
  secoes: SecaoSocial[]
  assinantes: Servidor[]
  visto: Visto
  dataEmissao: string       // AAAA-MM-DD
  fotos: FotoLaudo[]        // 0 a 8
  documentos?: DocumentoRel[]   // documentos da família, no tamanho real, em anexo
  responsavelDoc?: string       // CPF/RG do responsável (sai no termo de consentimento)
  dataVisita?: string | null    // AAAA-MM-DD: data do termo de consentimento
  consentimento?: boolean       // padrão: sim (o termo sai automaticamente na primeira página)
}

// Transforma o texto do modelo de vistoria no modelo do Relatório Social:
// títulos trocados e as 4 seções fixas viram um par título/corpo ({{H}} / {{B}}) repetido para cada seção.
function prepararModelo(xml: string): string {
  const tirar = (x: string, texto: string) => {
    const i = x.indexOf(`<w:t>${texto}</w:t>`)
    if (i < 0) throw new Error(`Modelo de relatório mudou: não achei "${texto}".`)
    return x.slice(0, inicioP(x, i)) + x.slice(fimP(x, i))
  }
  let m = xml
    .replace(/RELATÓRIO TÉCNICO DE VISTORIA/g, 'RELATÓRIO SOCIAL')
    .replace(/PROTOCOLO:/g, 'RELATÓRIO Nº:')
    .replace(/ANEXO\/FOTOS DO RELATÓRIO Nº \{numero\}/g, 'ANEXO/FOTOS PARA COMPROVAÇÃO DOS FATOS')
  for (const t of ['2. SITUAÇÃO CONSTATADA E ANÁLISE', '{{SITUACAO}}', '3. RECOMENDAÇÕES', '{{RECOMENDACOES}}', '4. CONCLUSÃO', '{{CONCLUSAO}}']) m = tirar(m, t)
  if (!m.includes('<w:t>1. OBJETO</w:t>') || !m.includes('<w:t>{{OBJETO}}</w:t>')) throw new Error('Modelo de relatório mudou: seção 1 não encontrada.')
  return m.replace('<w:t>1. OBJETO</w:t>', '<w:t>{{H}}</w:t>').replace('<w:t>{{OBJETO}}</w:t>', '<w:t>{{B}}</w:t>')
}

export async function gerarRelatorioSocial(d: DadosRelatorioSocial): Promise<Blob> {
  // trava de segurança: nunca sai Word com campo amarelo ou número em branco
  const pend = pendenciasSocial(d.identificacao, d.secoes.map(s => s.texto))
  if (!d.numero.trim()) pend.unshift('número do relatório')
  if (pend.length) throw new Error('ainda falta completar: ' + pend.join('; '))
  const resp = await fetch('/relatorio-vistoria.docx')
  if (!resp.ok) throw new Error('Modelo do relatório não encontrado no servidor.')
  const zip = await JSZip.loadAsync(await resp.arrayBuffer())
  const caminho = 'word/document.xml'
  let xml = prepararModelo(await zip.file(caminho)!.async('string'))

  const fotos = d.fotos.slice(0, 8)
  const emLinhas = (rotulo: string, v: string) =>
    quebrarTopo(rotulo, v).map(esc).join('</w:t><w:br/><w:t xml:space="preserve">')
  xml = xml.replace('{solicitante}', () => emLinhas('SOLICITANTE: ', d.solicitante)).replace('{ocorrencia}', () => emLinhas('OCORRÊNCIA: ', d.ocorrencia))
  const valores: Record<string, string> = {
    numero: d.numero,
    visto_nome: d.visto.nome, visto_cargo: d.visto.cargo, visto_decreto: d.visto.decreto,
    data_extenso: dataExtenso(d.dataEmissao),
  }
  xml = xml.replace(/\{(\w+)\}/g, (tag, chave: string) => chave in valores ? esc(valores[chave]) : tag)

  // Primeira página: identificação (um parágrafo por linha)
  xml = trocarParagrafo(xml, '{{IDENT}}', d.identificacao.map(l => runsSocial(l)))

  // Seções: título e corpo do modelo são repetidos para cada seção; o "RELATÓRIO SOCIAL" abre a página 2
  {
    const iH = xml.indexOf('<w:t>{{H}}</w:t>'), iB = xml.indexOf('<w:t>{{B}}</w:t>')
    const aH = inicioP(xml, iH), bH = fimP(xml, iH), bB = fimP(xml, iB)
    const protoH = xml.slice(aH, bH)
    const blocos: string[] = []
    if (d.consentimento !== false) {
      const ass = d.assinantes.find(s => s.id === 'barbara') ?? d.assinantes[d.assinantes.length - 1]
      const resp = [{ nome: d.solicitante.toUpperCase(), l1: 'Responsável familiar', l2: d.responsavelDoc ? `CPF/RG: ${d.responsavelDoc}` : undefined }]
      const hoje = d.dataEmissao.slice(0, 4)
      blocos.push(blocoConsentimento({
        dataLinha: d.dataVisita ? `Tefé/AM, ${dataExtenso(d.dataVisita)}.` : `Tefé/AM, ____ de _______________ de ${hoje}.`,
        assinaturas: ass ? [...resp, { nome: ass.nome.toUpperCase(), l1: ass.cargoAssinatura1, l2: ass.cargoAssinatura2 }] : resp,
      }))
    }
    blocos.push(paragrafo('**RELATÓRIO SOCIAL**', 'titulo'))
    // seção sem texto não leva título solto
    d.secoes.filter(s => s.texto.trim()).forEach((s, i) => {
      blocos.push(protoH.replace('{{H}}', () => esc(`${i + 1}. ${s.titulo.toUpperCase()}`)))
      blocos.push(...paragrafosDe(s.texto))
    })
    xml = xml.slice(0, aH) + blocos.join('') + xml.slice(bB)
  }

  xml = trocarParagrafo(xml, '{{RESPONSAVEIS}}', [runsSocial('Atenciosamente,')])
  {
    const i = xml.indexOf('<w:t>{{ASSINATURAS}}</w:t>')
    const maiusc = d.assinantes.map(s => ({ ...s, nome: s.nome.toUpperCase() }))
    xml = xml.slice(0, inicioP(xml, i)) + tabelaAssinaturas(maiusc) + xml.slice(fimP(xml, i))
  }

  // ---------- Anexo de fotos ----------
  const iIni = xml.indexOf('<w:t>{{ANEXO_INI}}</w:t>')
  const iFim = xml.indexOf('<w:t>{{ANEXO_FIM}}</w:t>')
  if (fotos.length === 0) {
    xml = xml.slice(0, inicioP(xml, iIni)) + xml.slice(fimP(xml, iFim))
  } else {
    const ids = [...xml.slice(iIni, iFim).matchAll(/r:embed="(rId\d+)"/g)].map(m => m[1])
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    fotos.forEach((f, k) => {
      const alvo = rels.match(new RegExp(`Id="${ids[k]}"[^>]*Target="([^"]+)"`))?.[1]
      if (alvo) zip.file(`word/${alvo}`, f.bytes)
    })
    const pa = inicioP(xml, xml.indexOf('<w:t>{{ANEXO_INI}}</w:t>'))
    const pb = inicioP(xml, xml.indexOf('<w:t>{{ANEXO2_INI}}</w:t>'))
    const pc = inicioP(xml, xml.indexOf('<w:t>{{ANEXO_FIM}}</w:t>'))
    const modelos = [xml.slice(pa, pb), xml.slice(pb, pc)]
    const legendas = fotos.map((f, k) => `Foto ${String(k + 1).padStart(2, '0')} – ${f.legenda.trim()}`)
    const paginas: string[] = []
    for (let p = 0; p * 2 < fotos.length; p++) {
      const de = p * 2, ate = Math.min(de + 2, fotos.length)
      paginas.push(renumerar(paginaDeFotos(modelos[p % 2], ids.slice(de, ate), legendas.slice(de, ate)), p))
    }
    xml = xml.slice(0, pa) + paginas.join('') + xml.slice(pc)
    xml = trocarParagrafo(xml, '{{ANEXO_FIM}}', [''])
  }

  // ---------- Anexo de documentos da família (tamanho real) ----------
  if (d.documentos && d.documentos.length > 0) {
    const { xml: anexo, midias } = montarAnexoDocumentos(d.documentos)
    const fim = xml.lastIndexOf('<w:sectPr')
    if (fim < 0) throw new Error('Modelo de relatório mudou: fim do documento não encontrado.')
    xml = xml.slice(0, fim) + anexo + xml.slice(fim)
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    zip.file('word/_rels/document.xml.rels', rels.replace('</Relationships>',
      midias.map(m => `<Relationship Id="${m.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.arquivo}"/>`).join('') + '</Relationships>'))
    midias.forEach(m => zip.file(`word/${m.arquivo}`, m.bytes))
  }

  if (xml.includes('{{')) throw new Error('Ficou campo sem preencher no relatório.')
  zip.file(caminho, xml)
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}

// 2026-11-26_49_RELATORIO_SOCIAL_Moises.docx
export function nomeArquivoRelatorioSocial(dataEmissao: string, numero: string, resp: string) {
  const num = numero.split('/')[0].replace(/\D/g, '') || 'SN'
  const nome = resp.trim().split(/\s+/)[0].normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '')
  return `${dataEmissao}_${num}_RELATORIO_SOCIAL_${nome || 'familia'}.docx`
}
