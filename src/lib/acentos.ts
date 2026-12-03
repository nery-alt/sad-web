// Corrige erro de digitação e acento que faltou no texto do Relatório de Vistoria (legendas e parágrafos).
// Só troca palavra em minúsculas ou com inicial maiúscula; não mexe em maiúsculas, siglas nem no resto do texto.
const ACENTOS: Record<string, string> = {
  agua: 'água', aguas: 'águas', residencia: 'residência', residencias: 'residências', imovel: 'imóvel', imoveis: 'imóveis',
  visivel: 'visível', visiveis: 'visíveis', possivel: 'possível', nao: 'não', tambem: 'também', ja: 'já', ate: 'até',
  familia: 'família', familias: 'famílias', crianca: 'criança', criancas: 'crianças', comodo: 'cômodo', comodos: 'cômodos',
  eletrica: 'elétrica', eletrico: 'elétrico', area: 'área', areas: 'áreas', construcao: 'construção', inundacao: 'inundação',
  incendio: 'incêndio', situacao: 'situação', protecao: 'proteção', habitacao: 'habitação', necessario: 'necessário',
  necessarios: 'necessários', orgao: 'órgão', orgaos: 'órgãos', erosao: 'erosão', sustentacao: 'sustentação', fundacao: 'fundação', fundacoes: 'fundações',
}
const ERROS: Record<string, string> = { resindencia: 'residência', resindencias: 'residências' }
const TOKEN = /[\p{L}\p{N}]+/gu
const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const maiusc = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase()

export function corrigirAcentos(texto: string): string {
  return texto.replace(TOKEN, w => {
    if (/\d/.test(w) || maiusc(w)) return w
    const k = sem(w)
    const troca = ERROS[k] ?? (ACENTOS[k] && w.toLowerCase() === k ? ACENTOS[k] : undefined)
    if (!troca) return w
    return w.charAt(0) !== w.charAt(0).toLowerCase() ? troca.charAt(0).toUpperCase() + troca.slice(1) : troca
  })
}
