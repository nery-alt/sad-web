import React, { useEffect, useRef, useState } from 'react'
import { X, FileDown, RotateCcw, ImagePlus, Trash2, Sparkles, Undo2, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { SERVIDORES } from '../lib/requerimentoAlvara'
import { iaLaudo, type TipoIA } from '../lib/iaLaudo'
import { VISTOS, recortarFoto, reduzirFoto } from '../lib/laudoAlvara'
import { gerarRelatorioVistoria, nomeArquivoRelatorio, MAX_FOTOS_RELATORIO } from '../lib/relatorioVistoria'
import {
  ORGAOS, type OrgaoEscolhido, nomeOrgao, textoObjeto, textoRecomendacoes, textoConclusao,
  numeroRelatorio, paragrafos, type DadosVistoria, paragrafoEncaminhamento, orgaosForaDaConclusao, fraseDoTipo, padronizarEndereco,
} from '../lib/vistoriaTextos'
import { corrigirAcentos } from '../lib/acentos'
import type { Protocolo } from '../types'

interface Foto { id: number; protocolo_id: number; ordem: number; url: string; legenda: string | null }

interface Relatorio {
  ocorrencia: string | null; pessoas_afetadas: string | null; endereco: string | null; bairro: string | null
  coordenadas: string | null; objeto: string | null; situacao: string | null; orgaos: OrgaoEscolhido[] | null
  outras_medidas: string | null; recomendacoes: string | null; conclusao: string | null; anotacoes: string | null
  locais?: Local[] | null
}

// Protocolo com vários endereços: cada vistoria do Sentinela com o mesmo protocolo (ou cada endereço incluído à mão)
// vira um imóvel, com situação, risco e fotos próprios. Um endereço só continua como sempre foi.
interface Local {
  slot: number            // fotos deste imóvel: ordem slot*10+1 … slot*10+8 (o 1º usa 1 a 8, como no endereço único)
  endereco: string; bairro: string; coordenadas: string; dataVistoria: string
  morador: string; cpf: string; afetadas: string; risco: string
  anotacoes: string; situacao: string
}
const FOTOS_POR_LOCAL = 8
const MAX_LOCAIS = MAX_FOTOS_RELATORIO / FOTOS_POR_LOCAL
const localVazio = (slot: number): Local => ({
  slot, endereco: '', bairro: '', coordenadas: '', dataVistoria: '', morador: '', cpf: '', afetadas: '', risco: '', anotacoes: '', situacao: '',
})

interface Ocorrencia {
  tipificacao: string | null; tipificacao_outro: string | null; endereco: string | null; bairro: string | null
  municipio_uf: string | null; latitude: number | null; longitude: number | null
  pessoas_afetadas: number | null; familias_afetadas: number | null
  descricao_situacao: string | null; recomendacoes: string | null; orgao_destino: string | null
  // vindos do app a partir da Fase 1 (12/11/2026)
  nivel_risco?: string | null; risco_iminente?: boolean | null; relatado?: string | null
  origem_tipo?: string | null; orgao_demandante?: string | null; documento_origem?: string | null; escopo_pedido?: string | null
  medidas?: string[] | null; desabrigados?: number | null; desalojados?: number | null; situacao_imovel?: string | null
  data_vistoria?: string | null
  pessoa_id?: number | null; solicitante_nome?: string | null
}

// Risco informado no app, do jeito que a IA e a tela mostram
const textoRisco = (o: Ocorrencia | null) => !o?.nivel_risco && !o?.risco_iminente ? ''
  : [o?.nivel_risco && `Nível de risco: ${o.nivel_risco}`, o?.risco_iminente && 'RISCO IMINENTE (pode ocorrer a qualquer momento)'].filter(Boolean).join(' — ')
// Grau de risco de um imóvel, do jeito que sai no relatório: "Alto – risco iminente"
const grauRisco = (o: Ocorrencia) => [o.nivel_risco, o.risco_iminente && 'risco iminente'].filter(Boolean).join(' – ')
const coordsDe = (lat: number | null | undefined, lng: number | null | undefined) =>
  lat != null && lng != null ? `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}` : ''
const qtd = (n: number | null | undefined, um: string, varios: string) => n ? `${doisDig(n)} ${n > 1 ? varios : um}` : ''
// "04 pessoas – 01 família; 02 desalojados" a partir de uma ou mais vistorias (soma)
function afetadasDe(ocs: Ocorrencia[]): string {
  const soma = (k: 'pessoas_afetadas' | 'familias_afetadas' | 'desabrigados' | 'desalojados') => ocs.reduce((t, x) => t + (x[k] || 0), 0)
  return [
    [qtd(soma('pessoas_afetadas'), 'pessoa', 'pessoas'), qtd(soma('familias_afetadas'), 'família', 'famílias')].filter(Boolean).join(' – '),
    qtd(soma('desabrigados'), 'desabrigado', 'desabrigados'), qtd(soma('desalojados'), 'desalojado', 'desalojados'),
  ].filter(Boolean).join('; ')
}
const semRepetir = (xs: string[]) => xs.filter((x, i) => xs.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i)
const enderecoCurto = (l: Local) => [padronizarEndereco(l.endereco), l.bairro.trim() && `bairro ${l.bairro.trim()}`].filter(Boolean).join(', ')

interface PessoaRel {
  nome: string | null; cpf: string | null; rg: string | null; telefone: string | null; endereco: string | null
  bairro: string | null; municipio: string | null; gps_lat: number | null; gps_lng: number | null
}

const MAX_FOTOS = 8
const hojeISO = () => new Date().toLocaleDateString('sv-SE')
const inp = 'w-full p-2 border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20'
const lbl = 'block text-xs font-bold text-text-secondary uppercase mb-1'
// frase com ponto final (não mexe se já termina em pontuação)
const comPonto = (t: string) => { const s = t.trim().replace(/[,;]+$/, ''); return !s || /[.!?:)\]]$/.test(s.replace(/\*+$/, '')) ? s : s + '.' }
const ajeitarLegenda = (t: string) => {
  const s = corrigirAcentos(t.trim().replace(/\s+/g, ' '))
  if (!s) return s
  const c = s.charAt(0).toUpperCase() + s.slice(1)
  return /[.!?)]$/.test(c) ? c : c + '.'
}
function doisDig(n: number) { return String(n).padStart(2, '0') }
// "2026-12-03" -> "03/12/2026"
const dataBR = (iso: string) => iso ? iso.slice(0, 10).split('-').reverse().join('/') : ''
// "são joão" -> "São João" (só quando veio tudo minúsculo do cadastro)
const capitalizar = (s: string) => s && s === s.toLowerCase()
  ? s.replace(/(^|\s)(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()).replace(/\s(De|Da|Do|Das|Dos|E)\s/g, m => m.toLowerCase())
  : s

// órgãos que vieram do aplicativo ("SEMIO, SEMMA") -> escolhas
function orgaosDoApp(texto: string | null): OrgaoEscolhido[] {
  if (!texto) return []
  return texto.split(/[,;/]/).map(s => s.trim().toUpperCase()).filter(Boolean)
    .map(s => s === 'SEMMA' ? 'SEMMALP' : s)
    .filter(s => s !== 'SEMDCEP' && s !== 'OUTROS')
    .map(s => ORGAOS.some(o => o.sigla === s) ? { sigla: s } : { sigla: 'OUTRO', nome: s })
}

// Quadros de foto de um bloco (endereço único = slot 0, fotos 1 a 8; cada imóvel = o seu slot, fotos slot*10+1 a slot*10+8)
const GradeFotos: React.FC<{
  slot: number; n: number; fotos: Foto[]; enviando: number | null
  onEscolher: (ordem: number) => void; onRemover: (f: Foto) => void; onLegenda: (f: Foto, legenda: string) => void
}> = ({ slot, n, fotos, enviando, onEscolher, onRemover, onLegenda }) => (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {Array.from({ length: n }, (_, i) => slot * 10 + i + 1).map(ordem => {
                const f = fotos.find(x => x.ordem === ordem)
                return (
                  <div key={ordem} className="border border-gray-200 rounded p-2 flex flex-col gap-2">
                    <div className="text-[11px] font-bold text-text-secondary">Foto {doisDig(ordem - slot * 10)}</div>
                    {f ? (
                      <img src={f.url} alt={`Foto ${ordem}`} className="w-full aspect-[10/11] object-cover rounded" />
                    ) : (
                      <div className="w-full aspect-[10/11] rounded bg-gray-50 border border-dashed border-gray-300 flex items-center justify-center text-gray-400 text-xs">sem foto</div>
                    )}
                    <div className="flex gap-1">
                      <button type="button" onClick={() => onEscolher(ordem)} disabled={enviando !== null}
                        className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-xs border border-gray-200 text-text-secondary hover:bg-gray-50">
                        <ImagePlus size={13} /> {enviando === ordem ? 'Enviando…' : f ? 'Trocar' : 'Enviar'}
                      </button>
                      {f && <button type="button" onClick={() => onRemover(f)} className="p-1 rounded hover:bg-error-expired/10 text-error-expired" title="Remover"><Trash2 size={13} /></button>}
                    </div>
                    {f && (
                      <input key={`${f.id}-${f.legenda}`} className="w-full p-1 border border-gray-200 rounded text-xs" placeholder="Legenda (ex.: Muro inclinado)"
                        defaultValue={f.legenda || ''} onBlur={e => onLegenda(f, e.target.value.trim())} />
                    )}
                  </div>
                )
              })}
            </div>
)

export const RelatorioVistoriaModal: React.FC<{ protocolo: Protocolo; onClose: () => void }> = ({ protocolo: p, onClose }) => {
  const numero = numeroRelatorio(p.numero)
  const [carregando, setCarregando] = useState(true)
  const [pessoa, setPessoa] = useState<PessoaRel | null>(null)
  const [temOcorrencia, setTemOcorrencia] = useState(false)

  // identificação
  const [ocorrencia, setOcorrencia] = useState('')
  const [afetadas, setAfetadas] = useState('')
  const [endereco, setEndereco] = useState('')
  const [bairro, setBairro] = useState('')
  const [municipio, setMunicipio] = useState('Tefé/AM')
  const [coordenadas, setCoordenadas] = useState('')
  const [dataVistoria, setDataVistoria] = useState('')
  // textos
  const [anotacoes, setAnotacoes] = useState('')
  const [objeto, setObjeto] = useState('')
  const [situacao, setSituacao] = useState('')
  const [orgaos, setOrgaos] = useState<OrgaoEscolhido[]>([])
  const [outroOrgao, setOutroOrgao] = useState('')
  const [outrasMedidas, setOutrasMedidas] = useState('')
  const [recomendacoes, setRecomendacoes] = useState('')
  const [conclusao, setConclusao] = useState('')
  // escolhas
  const [vistoId, setVistoId] = useState(VISTOS[0].id)
  const [assinantes, setAssinantes] = useState<string[]>(['reumano'])
  const [dataEmissao, setDataEmissao] = useState(hojeISO())
  // fotos / IA / geração
  const [fotos, setFotos] = useState<Foto[]>([])
  const [enviandoFoto, setEnviandoFoto] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [slotAlvo, setSlotAlvo] = useState<number | null>(null)
  const [iaOcupada, setIaOcupada] = useState<string | null>(null)
  const [desfazer, setDesfazer] = useState<Record<string, string>>({})
  const [gerando, setGerando] = useState(false)
  const [ultimaVia, setUltimaVia] = useState<string | null>(null)
  const [origem, setOrigem] = useState<{ documento?: string; orgao?: string }>({})
  const [risco, setRisco] = useState('')
  const [iminente, setIminente] = useState(false)
  const [locais, setLocais] = useState<Local[]>([])
  const varios = locais.length > 0

  const dados = (): DadosVistoria => ({
    ocorrencia, endereco, bairro, municipio, iminente, ...origem,
    locais: varios ? locais.map(l => ({ endereco: l.endereco, bairro: l.bairro })) : undefined,
  })

  useEffect(() => {
    let ativo = true
    ;(async () => {
      const [{ data: rel }, { data: oc }, { data: pe }, { data: fts }] = await Promise.all([
        supabase.from('relatorios_vistoria').select('*').eq('protocolo_id', p.id!).maybeSingle(),
        supabase.from('ocorrencias').select('*').eq('protocolo', p.numero).order('created_at', { ascending: true }),
        p.pessoa_id ? supabase.from('pessoas').select('nome,cpf,rg,telefone,endereco,bairro,municipio,gps_lat,gps_lng').eq('id', p.pessoa_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('vistoria_fotos').select('*').eq('protocolo_id', p.id!).order('ordem'),
      ])
      if (!ativo) return
      const r = rel as Relatorio | null, ps = pe as PessoaRel | null
      // todas as vistorias do Sentinela com este protocolo (a mais recente é a referência quando há uma só)
      const ocs = ((oc as Ocorrencia[] | null) || []).filter(x => !(x as { apagado_em?: string | null }).apagado_em)
      const o = ocs[ocs.length - 1] ?? null
      setUltimaVia((rel as { relatorio_url?: string | null } | null)?.relatorio_url || null)
      setPessoa(ps); setTemOcorrencia(!!o); setFotos((fts as Foto[]) || [])

      // vários endereços: o que foi salvo no rascunho ou, na 1ª vez, uma vistoria do Sentinela por imóvel
      let locaisIni: Local[] = r?.locais?.length ? r.locais : []
      if (!locaisIni.length && ocs.length > 1) {
        const ids = [...new Set(ocs.map(x => x.pessoa_id).filter((x): x is number => !!x))]
        const { data: pss } = ids.length ? await supabase.from('pessoas').select('id,nome,cpf').in('id', ids) : { data: [] }
        if (!ativo) return
        locaisIni = ocs.map((x, i) => {
          const pp = ((pss || []) as { id: number; nome: string | null; cpf: string | null }[]).find(y => y.id === x.pessoa_id)
          return {
            ...localVazio(i), endereco: x.endereco || '', bairro: capitalizar(x.bairro || ''), coordenadas: coordsDe(x.latitude, x.longitude),
            dataVistoria: x.data_vistoria || '', morador: x.solicitante_nome || pp?.nome || '', cpf: pp?.cpf || '',
            afetadas: afetadasDe([x]), risco: grauRisco(x),
            anotacoes: [
              x.descricao_situacao && `Constatado na vistoria: ${x.descricao_situacao}`,
              x.relatado && `Relatado por moradores (não constatado; escrever como "segundo relatos"): ${x.relatado}`,
              x.situacao_imovel && `Situação do imóvel: ${x.situacao_imovel}`,
            ].filter(Boolean).join('\n'),
          }
        })
      }
      setLocais(locaisIni)

      const lat = o?.latitude ?? ps?.gps_lat, lng = o?.longitude ?? ps?.gps_lng
      const tipOc = o ? (o.tipificacao && o.tipificacao !== 'Outros' ? fraseDoTipo(o.tipificacao) : o.tipificacao_outro) : null
      const orig = o?.origem_tipo === 'orgao' ? { documento: o.documento_origem || undefined, orgao: o.orgao_demandante || undefined } : {}
      const umaSo = ocs.length <= 1
      setOrigem(orig); setRisco(umaSo ? textoRisco(o) : ''); setIminente(ocs.some(x => x.risco_iminente))
      setDataVistoria(ocs.map(x => x.data_vistoria).find(Boolean) || '')
      const d: DadosVistoria = {
        ocorrencia: r?.ocorrencia || tipOc || p.assunto || '',
        endereco: r?.endereco || o?.endereco || ps?.endereco || '',
        bairro: r?.bairro || capitalizar(o?.bairro || ps?.bairro || ''),
        municipio: o?.municipio_uf || 'Tefé/AM',
        iminente: ocs.some(x => x.risco_iminente),
        ...orig,
        locais: locaisIni.length ? locaisIni.map(l => ({ endereco: l.endereco, bairro: l.bairro })) : undefined,
      }
      // medidas marcadas no app + outras medidas digitadas -> "Outras medidas" (uma por linha), juntando as vistorias
      const medidasApp = semRepetir(ocs.flatMap(x => [...(x.medidas || []), ...String(x.recomendacoes || '').split('\n')]).map(x => x.trim()).filter(Boolean)).join('\n')
      const orgApp = ocs.flatMap(x => orgaosDoApp(x.orgao_destino ?? null))
        .filter((x, i, xs) => xs.findIndex(y => y.sigla === x.sigla && (y.nome || '') === (x.nome || '')) === i)
      const org = r?.orgaos?.length ? r.orgaos : orgApp
      setOcorrencia(d.ocorrencia); setEndereco(d.endereco); setBairro(d.bairro); setMunicipio(d.municipio)
      setAfetadas(r?.pessoas_afetadas || afetadasDe(ocs))
      setCoordenadas(r?.coordenadas || coordsDe(lat, lng))
      setAnotacoes(r?.anotacoes || (umaSo ? [
        o?.escopo_pedido && `Pedido do órgão (o relatório deve responder): ${o.escopo_pedido}`,
        o?.descricao_situacao && `Constatado na vistoria: ${o.descricao_situacao}`,
        o?.relatado && `Relatado por moradores (não constatado; escrever como "segundo relatos"): ${o.relatado}`,
        textoRisco(o),
        o?.situacao_imovel && `Situação do imóvel: ${o.situacao_imovel}`,
        !o?.medidas?.length && o?.recomendacoes && `Recomendações de campo: ${o.recomendacoes}`,
      ] : [
        o?.escopo_pedido && `Pedido do órgão (o relatório deve responder): ${o.escopo_pedido}`,
      ]).filter(Boolean).join('\n'))
      setObjeto(r?.objeto || textoObjeto(d))
      setSituacao(r?.situacao || '')
      setOrgaos(org)
      const medidasIni = r?.outras_medidas || (ocs.some(x => x.medidas?.length) ? medidasApp : '')
      setOutrasMedidas(medidasIni)
      setRecomendacoes(r?.recomendacoes || textoRecomendacoes(org, medidasIni, d.iminente))
      setConclusao(r?.conclusao || textoConclusao(d, org, medidasIni))
      setCarregando(false)
    })()
    return () => { ativo = false }
  }, [p.id, p.numero, p.pessoa_id, p.assunto])

  // ---------- Órgãos ----------
  const marcado = (sigla: string) => orgaos.some(o => o.sigla === sigla)
  const mudarOrgaos = (novos: OrgaoEscolhido[]) => {
    // recomendações e conclusão acompanham, se ainda não foram editadas à mão
    if (recomendacoes === textoRecomendacoes(orgaos, outrasMedidas, iminente)) setRecomendacoes(textoRecomendacoes(novos, outrasMedidas, iminente))
    if (conclusao === textoConclusao(dados(), orgaos, outrasMedidas)) setConclusao(textoConclusao(dados(), novos, outrasMedidas))
    setOrgaos(novos)
  }
  const alternar = (sigla: string) => mudarOrgaos(marcado(sigla) ? orgaos.filter(o => o.sigla !== sigla) : [...orgaos, { sigla }])
  const addOutro = () => {
    const nome = outroOrgao.trim()
    if (!nome) return
    mudarOrgaos([...orgaos, { sigla: 'OUTRO', nome }]); setOutroOrgao('')
  }
  const tirarOutro = (nome?: string) => mudarOrgaos(orgaos.filter(o => !(o.sigla === 'OUTRO' && o.nome === nome)))
  const mudarMedidas = (t: string) => {
    if (recomendacoes === textoRecomendacoes(orgaos, outrasMedidas, iminente)) setRecomendacoes(textoRecomendacoes(orgaos, t, iminente))
    if (conclusao === textoConclusao(dados(), orgaos, outrasMedidas)) setConclusao(textoConclusao(dados(), orgaos, t))
    setOutrasMedidas(t)
  }
  // ---------- Vários endereços ----------
  // Objeto e Conclusão acompanham a lista de endereços, se ainda não foram editados à mão
  const mudarLocais = (novos: Local[], extra: Partial<DadosVistoria> = {}) => {
    const antes = dados()
    const depois: DadosVistoria = { ...antes, ...extra, locais: novos.length ? novos.map(l => ({ endereco: l.endereco, bairro: l.bairro })) : undefined }
    if (objeto === textoObjeto(antes)) setObjeto(textoObjeto(depois))
    if (conclusao === textoConclusao(antes, orgaos, outrasMedidas)) setConclusao(textoConclusao(depois, orgaos, outrasMedidas))
    setLocais(novos)
  }
  const setLocal = (i: number, parte: Partial<Local>) => mudarLocais(locais.map((l, k) => k === i ? { ...l, ...parte } : l))
  const setSituacaoLocal = (i: number, t: string) => setLocais(prev => prev.map((l, k) => k === i ? { ...l, situacao: t } : l))
  const adicionarLocal = () => {
    if (locais.length >= MAX_LOCAIS) { alert(`O relatório aceita até ${MAX_LOCAIS} endereços.`); return }
    if (!varios) {
      // o endereço que já está na tela vira o Imóvel 1 (com as fotos 1 a 8 que já tem)
      const primeiro: Local = {
        ...localVazio(0), endereco, bairro, coordenadas, dataVistoria, afetadas, situacao,
        morador: pessoa?.nome || p.pessoa_nome || '', cpf: pessoa?.cpf || '', risco: '',
      }
      setSituacao('')
      mudarLocais([primeiro, localVazio(1)])
    } else {
      mudarLocais([...locais, localVazio(Math.max(...locais.map(l => l.slot)) + 1)])
    }
  }
  const removerLocal = async (i: number) => {
    const l = locais[i]
    const fs = fotos.filter(f => naFaixa(f.ordem, l.slot))
    if (!window.confirm(`Tirar o Imóvel ${i + 1}${l.endereco.trim() ? ` (${l.endereco.trim()})` : ''} do relatório?` +
      (fs.length ? `\n\nAs ${fs.length} foto(s) dele serão apagadas.` : ''))) return
    if (fs.length) {
      const { error } = await supabase.from('vistoria_fotos').delete().in('id', fs.map(f => f.id))
      if (error) { alert('Não foi possível apagar as fotos: ' + error.message); return }
      setFotos(prev => prev.filter(f => !fs.some(x => x.id === f.id)))
    }
    const resto = locais.filter((_, k) => k !== i)
    if (resto.length === 1 && resto[0].slot === 0) {
      // sobrou só o 1º: volta a ser um endereço só, como antes
      const u = resto[0]
      setEndereco(u.endereco); setBairro(u.bairro); setCoordenadas(u.coordenadas)
      if (u.dataVistoria) setDataVistoria(u.dataVistoria)
      setSituacao([situacao, u.situacao].filter(t => t.trim()).join('\n\n'))
      mudarLocais([], { endereco: u.endereco, bairro: u.bairro })
    } else {
      mudarLocais(resto)
    }
  }

  const refazer = () => {
    if (!window.confirm('Refazer Objeto, Recomendações e Conclusão a partir dos dados e órgãos marcados? O que você editou nesses campos será substituído.')) return
    setObjeto(textoObjeto(dados())); setRecomendacoes(textoRecomendacoes(orgaos, outrasMedidas, iminente)); setConclusao(textoConclusao(dados(), orgaos, outrasMedidas))
  }

  // ---------- IA ----------
  type Campo = 'objeto' | 'situacao' | 'recomendacoes' | 'conclusao'
  const campos: Record<Campo, { tipo: TipoIA; valor: string; set: (v: string) => void }> = {
    objeto: { tipo: 'vistoria_objeto', valor: objeto, set: setObjeto },
    situacao: { tipo: 'vistoria_situacao', valor: situacao, set: setSituacao },
    recomendacoes: { tipo: 'vistoria_recomendacoes', valor: recomendacoes, set: setRecomendacoes },
    conclusao: { tipo: 'vistoria_conclusao', valor: conclusao, set: setConclusao },
  }
  const contexto = () => [
    `Ocorrência: ${ocorrencia}`, dataVistoria && `Data da vistoria: ${dataBR(dataVistoria)}`,
    varios ? `Imóveis vistoriados: ${locais.map((l, i) => `${i + 1}) ${enderecoCurto(l)}`).join('; ')}, ${municipio}`
      : `Local: ${[endereco, bairro && `bairro ${bairro}`, municipio].filter(Boolean).join(', ')}`,
    origem.documento && `Vistoria em atendimento a: ${origem.documento}${origem.orgao ? ` (${origem.orgao})` : ''}`,
    risco && `${risco}. O texto deve deixar esse grau de risco claro, sem amenizar.`,
    afetadas && `Pessoas afetadas: ${afetadas}`, anotacoes && `Anotações: ${anotacoes}`,
  ].filter(Boolean).join('\n')
  const melhorar = async (campo: Campo) => {
    const c = campos[campo]
    // a situação pode nascer só das anotações; os outros campos precisam de texto-base
    const base = campo === 'situacao' && !c.valor.trim() ? [`Ocorrência: ${ocorrencia}.`, afetadas && `Pessoas afetadas: ${afetadas}.`].filter(Boolean).join(' ') : c.valor
    if (!base.trim()) { alert('Não há texto para a IA trabalhar.'); return }
    setIaOcupada(campo)
    try {
      const { texto, conflitos } = await iaLaudo(c.tipo, base, contexto())
      setDesfazer(d => ({ ...d, [campo]: c.valor }))
      c.set(texto)
      if (conflitos.length) alert('A IA encontrou pontos que NÃO entraram no texto:\n\n• ' + conflitos.join('\n• ') + '\n\nConfira as anotações e, se for o caso, ajuste o texto à mão.')
    } catch (e) {
      alert('IA: ' + (e instanceof Error ? e.message : String(e)) + ' Seu texto foi mantido.')
    } finally {
      setIaOcupada(null)
    }
  }
  const voltar = (campo: Campo) => {
    const antigo = desfazer[campo]
    if (antigo === undefined) return
    campos[campo].set(antigo)
    setDesfazer(d => { const n = { ...d }; delete n[campo]; return n })
  }
  const botaoIA = (campo: Campo) => (
    <span className="flex items-center gap-2 normal-case">
      {desfazer[campo] !== undefined && (
        <button type="button" onClick={() => voltar(campo)} className="flex items-center gap-1 text-[11px] text-text-secondary hover:underline font-normal"><Undo2 size={11} /> Desfazer IA</button>
      )}
      <button type="button" onClick={() => melhorar(campo)} disabled={iaOcupada !== null}
        className="flex items-center gap-1 text-[11px] text-purple-700 hover:underline font-bold disabled:opacity-50">
        <Sparkles size={12} /> {iaOcupada === campo ? 'Escrevendo…' : iaOcupada ? 'aguarde…' : campo === 'situacao' && !situacao.trim() ? 'Escrever com IA' : 'Melhorar com IA'}
      </button>
    </span>
  )
  // IA na situação de um imóvel (vários endereços)
  const melhorarLocal = async (i: number) => {
    const l = locais[i], chave = `local${l.slot}`
    const base = l.situacao.trim() || [`Ocorrência: ${ocorrencia}.`, l.afetadas && `Pessoas afetadas: ${l.afetadas}.`].filter(Boolean).join(' ')
    setIaOcupada(chave)
    try {
      const ctx = [
        contexto(), `Este texto é só do Imóvel ${i + 1}: ${enderecoCurto(l)}`, l.morador && `Morador/responsável: ${l.morador}`,
        l.risco && `Grau de risco deste imóvel: ${l.risco}. O texto deve deixar esse grau de risco claro, sem amenizar.`,
        l.afetadas && `Pessoas afetadas neste imóvel: ${l.afetadas}`, l.anotacoes && `Anotações deste imóvel: ${l.anotacoes}`,
      ].filter(Boolean).join('\n')
      const { texto, conflitos } = await iaLaudo('vistoria_situacao', base, ctx)
      setDesfazer(d => ({ ...d, [chave]: l.situacao }))
      setSituacaoLocal(i, texto)
      if (conflitos.length) alert('A IA encontrou pontos que NÃO entraram no texto:\n\n• ' + conflitos.join('\n• ') + '\n\nConfira as anotações e, se for o caso, ajuste o texto à mão.')
    } catch (e) {
      alert('IA: ' + (e instanceof Error ? e.message : String(e)) + ' Seu texto foi mantido.')
    } finally {
      setIaOcupada(null)
    }
  }
  const botaoIALocal = (i: number) => {
    const l = locais[i], chave = `local${l.slot}`
    return (
      <span className="flex items-center gap-2 normal-case">
        {desfazer[chave] !== undefined && (
          <button type="button" onClick={() => { setSituacaoLocal(i, desfazer[chave]); setDesfazer(d => { const n = { ...d }; delete n[chave]; return n }) }}
            className="flex items-center gap-1 text-[11px] text-text-secondary hover:underline font-normal"><Undo2 size={11} /> Desfazer IA</button>
        )}
        <button type="button" onClick={() => melhorarLocal(i)} disabled={iaOcupada !== null}
          className="flex items-center gap-1 text-[11px] text-purple-700 hover:underline font-bold disabled:opacity-50">
          <Sparkles size={12} /> {iaOcupada === chave ? 'Escrevendo…' : iaOcupada ? 'aguarde…' : !l.situacao.trim() ? 'Escrever com IA' : 'Melhorar com IA'}
        </button>
      </span>
    )
  }

  const corrigirLegendas = async () => {
    const comLegenda = [...fotos].sort((x, y) => x.ordem - y.ordem).filter(f => (f.legenda || '').trim())
    if (!comLegenda.length) { alert('Nenhuma legenda para corrigir.'); return }
    setIaOcupada('legendas')
    try {
      const linhas = (await iaLaudo('laudo_legendas', comLegenda.map(f => (f.legenda || '').trim()).join('\n'))).texto
        .split('\n').map(l => l.trim()).filter(Boolean)
      if (linhas.length !== comLegenda.length) throw new Error('a IA devolveu uma quantidade diferente de legendas.')
      for (let i = 0; i < comLegenda.length; i++) await salvarLegenda(comLegenda[i], linhas[i])
    } catch (e) {
      alert('IA: ' + (e instanceof Error ? e.message : String(e)) + ' As legendas foram mantidas.')
    } finally {
      setIaOcupada(null)
    }
  }

  // ---------- Fotos ----------
  const recarregarFotos = async () => {
    const { data, error } = await supabase.from('vistoria_fotos').select('*').eq('protocolo_id', p.id!).order('ordem')
    if (!error && data) setFotos(data as Foto[])
  }
  const escolherFoto = (ordem: number) => { setSlotAlvo(ordem); fileRef.current?.click() }
  const onFoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || slotAlvo == null) return
    setEnviandoFoto(slotAlvo)
    try {
      const reduzida = await reduzirFoto(file)
      const path = `vistorias/fotos/${p.id}_${slotAlvo}_${Date.now()}.jpg`
      const { error: upErr } = await supabase.storage.from('documentos').upload(path, reduzida, { upsert: true, contentType: 'image/jpeg' })
      if (upErr) throw upErr
      const url = supabase.storage.from('documentos').getPublicUrl(path).data.publicUrl
      const atual = fotos.find(f => f.ordem === slotAlvo)
      const { error } = await supabase.from('vistoria_fotos').upsert(
        { protocolo_id: p.id, ordem: slotAlvo, url, legenda: atual?.legenda ?? '' }, { onConflict: 'protocolo_id,ordem' })
      if (error) throw error
      await recarregarFotos()
    } catch (err) {
      alert('Não foi possível enviar a foto: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setEnviandoFoto(null); setSlotAlvo(null)
    }
  }
  const salvarLegenda = async (f: Foto, legenda: string) => {
    if ((f.legenda || '') === legenda) return
    const { error } = await supabase.from('vistoria_fotos').update({ legenda }).eq('id', f.id)
    if (error) alert('Não foi possível salvar a legenda: ' + error.message)
    else setFotos(prev => prev.map(x => x.id === f.id ? { ...x, legenda } : x))
  }
  const removerFoto = async (f: Foto) => {
    if (!window.confirm(`Remover a foto ${f.ordem}?`)) return
    const { error } = await supabase.from('vistoria_fotos').delete().eq('id', f.id)
    if (error) alert('Não foi possível remover: ' + error.message)
    else setFotos(prev => prev.filter(x => x.id !== f.id))
  }
  // Fotos de um bloco (endereço único: ordem 1 a 8; imóvel k: slot*10+1 a slot*10+8)
  function naFaixa(ordem: number, slot: number) { return ordem > slot * 10 && ordem <= slot * 10 + FOTOS_POR_LOCAL }
  const fotosDoBloco = (slot: number) => [...fotos].filter(f => naFaixa(f.ordem, slot)).sort((x, y) => x.ordem - y.ordem)
  // quantos quadros mostrar no bloco: as fotos existentes + 1 vazio (até 8); e os quadros vazios no meio
  const quadrosDe = (slot: number) => {
    const maior = fotosDoBloco(slot).reduce((m, f) => Math.max(m, f.ordem - slot * 10), 0)
    return {
      n: Math.min(FOTOS_POR_LOCAL, Math.max(4, maior + 1)),
      buracos: Array.from({ length: maior }, (_, i) => i + 1).filter(o => !fotos.some(f => f.ordem === slot * 10 + o)),
    }
  }
  const blocos = varios ? locais.map(l => l.slot) : [0]
  const fotosUsadas = blocos.flatMap(fotosDoBloco)
  const buracos = blocos.flatMap((slot, i) => quadrosDe(slot).buracos.map(o => varios ? `${o} do Imóvel ${i + 1}` : String(o)))

  // ---------- Salvar / gerar ----------
  const itensRecomendacao = recomendacoes.split('\n').map(s => s.trim().replace(/^\d+[.)-]\s*/, '')).filter(Boolean)
  const faltando = [
    !ocorrencia.trim() && 'a ocorrência',
    varios ? locais.some(l => !l.endereco.trim()) && 'o endereço de algum imóvel' : !endereco.trim() && 'o endereço',
    !objeto.trim() && 'o Objeto',
    varios ? locais.some(l => !l.situacao.trim()) && 'a Situação de algum imóvel' : !situacao.trim() && 'a Situação constatada',
    !itensRecomendacao.length && 'as Recomendações',
    !conclusao.trim() && 'a Conclusão',
    orgaos.some(o => !nomeOrgao(o)) && 'o nome de um órgão',
    buracos.length > 0 && `a foto ${buracos.join(', ')} (há quadro vazio no meio)`,
    fotosUsadas.some(f => !(f.legenda || '').trim()) && 'a legenda de alguma foto',
  ].filter(Boolean) as string[]

  const registro = () => ({
    protocolo_id: p.id, ocorrencia: ocorrencia.trim(), pessoas_afetadas: afetadas.trim() || null,
    endereco: varios ? locais.map(l => l.endereco.trim()).filter(Boolean).join(' | ') : endereco.trim(),
    bairro: (varios ? semRepetir(locais.map(l => l.bairro.trim()).filter(Boolean)).join(' | ') : bairro.trim()) || null,
    coordenadas: (varios ? '' : coordenadas.trim()) || null, locais: varios ? locais : null,
    objeto: objeto.trim(), situacao: situacao.trim(), orgaos, outras_medidas: outrasMedidas.trim() || null,
    recomendacoes: recomendacoes.trim(), conclusao: conclusao.trim(), anotacoes: anotacoes.trim() || null,
    atualizado_em: new Date().toISOString(),
  })
  const salvarRascunho = async () => {
    const { error } = await supabase.from('relatorios_vistoria').upsert(registro(), { onConflict: 'protocolo_id' })
    if (error) alert('Não foi possível salvar: ' + error.message)
    else alert('Rascunho salvo.')
  }

  const gerar = async () => {
    if (faltando.length) { alert('Falta preencher: ' + faltando.join('; ') + '.'); return }
    // a Conclusão tem que encaminhar para os mesmos órgãos das Recomendações
    const fora = orgaosForaDaConclusao(conclusao, orgaos)
    if (fora.length) {
      if (window.confirm(`A Conclusão não cita: ${fora.join(', ')}, que ${fora.length > 1 ? 'estão' : 'está'} nas Recomendações.\n\n` +
        'OK = trocar o último parágrafo da Conclusão pelo encaminhamento certo (confira e clique em Baixar Word de novo).\n' +
        'Cancelar = gerar assim mesmo.')) {
        const ps = paragrafos(conclusao)
        const ultimoEhEncaminhamento = ps.length > 1 && /encaminh/i.test(ps[ps.length - 1])
        setConclusao([...(ultimoEhEncaminhamento ? ps.slice(0, -1) : ps), paragrafoEncaminhamento(orgaos, outrasMedidas, iminente)].join('\n\n'))
        return
      }
    }
    if (!window.confirm(`Gerar o Relatório ${numero} com ${fotosUsadas.length} foto(s)${varios ? ` de ${locais.length} imóveis` : ''}?`)) return
    setGerando(true)
    try {
      const fotosRel = []
      for (const [i, slot] of blocos.entries()) {
        for (const f of fotosDoBloco(slot)) {
          const blob = await (await fetch(f.url)).blob()
          fotosRel.push({ bytes: await recortarFoto(blob), legenda: (varios ? `Imóvel ${i + 1} – ` : '') + ajeitarLegenda(f.legenda || '') })
        }
      }
      // vários endereços: datas das vistorias ("03/12/2026" ou "03/12/2026 a 05/12/2026")
      const datas = [...new Set(locais.map(l => l.dataVistoria).filter(Boolean))].sort()
      const dataTopo = varios && datas.length ? (datas.length > 1 ? `${dataBR(datas[0])} a ${dataBR(datas[datas.length - 1])}` : dataBR(datas[0])) : dataBR(dataVistoria)
      const pontuar = (t: string) => comPonto(corrigirAcentos(t))
      const doc = await gerarRelatorioVistoria({
        numero,
        solicitante: pessoa?.nome || p.pessoa_nome || '',
        ocorrencia: ocorrencia.trim(),
        identificacao: [
          ['CPF', pessoa?.cpf], ['RG', pessoa?.rg], ['Telefone', pessoa?.telefone],
          ['Data da vistoria', dataTopo],
          ...(varios
            // só o endereço (a linha corre ao lado do quadro do VISTO); o bairro sai se não couber
            ? locais.map((l, i): [string, string] => [`Imóvel ${i + 1}`,
                enderecoCurto(l).length + 10 <= 50 ? enderecoCurto(l) : padronizarEndereco(l.endereco)])
            : [['Endereço', padronizarEndereco(endereco)], ['Bairro', bairro]] as [string, string][]),
          ['Município/UF', municipio],
          ['Coordenadas geográficas', varios ? null : coordenadas], ['Pessoas afetadas', afetadas],
        ],
        // acento que faltou e ponto final em cada parágrafo/item
        objeto: paragrafos(objeto).map(pontuar),
        // vários endereços: texto geral (opcional) e, para cada imóvel, título, situação, coordenadas e grau de risco
        situacao: varios ? [
          ...paragrafos(situacao).map(pontuar),
          ...locais.flatMap((l, i) => [
            `**Imóvel ${i + 1} – ${enderecoCurto(l)}**`,
            ...(l.morador.trim() ? [`Morador/responsável: ${l.morador.trim()}${l.cpf.trim() ? ` (CPF ${l.cpf.trim()})` : ''}.`] : []),
            ...paragrafos(l.situacao).map(pontuar),
            ...(l.coordenadas.trim() ? [`Coordenadas geográficas: ${l.coordenadas.trim()}.`] : []),
            ...(l.risco.trim() ? [`**Grau de risco:** ${pontuar(l.risco.trim())}`] : []),
          ]),
        ] : paragrafos(situacao).map(pontuar),
        recomendacoes: itensRecomendacao.map(pontuar),
        conclusao: paragrafos(conclusao).map(pontuar),
        assinantes: SERVIDORES.filter(s => assinantes.includes(s.id)),
        visto: VISTOS.find(v => v.id === vistoId)!,
        dataEmissao,
        fotos: fotosRel,
      })
      const nomeArq = nomeArquivoRelatorio(dataEmissao, numero, `${ocorrencia} ${pessoa?.nome?.split(' ')[0] || ''}`)
      const url = URL.createObjectURL(doc)
      const link = document.createElement('a')
      link.href = url; link.download = nomeArq
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)

      // guarda os textos e o Word num lugar só: o dossiê da pessoa, ligado a este protocolo
      // (aparece em Pessoas/Dossiês e no protocolo). Gerar de novo substitui a via anterior.
      const avisos: string[] = []
      const path = `vistorias/relatorios/${p.id}_${new Date().getTime()}.docx`
      const { error: e1 } = await supabase.storage.from('documentos').upload(path, doc, { upsert: true })
      const pub = e1 ? null : supabase.storage.from('documentos').getPublicUrl(path).data.publicUrl
      if (e1) avisos.push('cópia do Word: ' + e1.message)
      const { error: e2 } = await supabase.from('relatorios_vistoria').upsert({ ...registro(), relatorio_url: pub }, { onConflict: 'protocolo_id' })
      if (e2) avisos.push('textos: ' + e2.message)
      if (pub) {
        const hoje = new Date()
        const dataRec = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
        const reg = {
          pessoa_id: p.pessoa_id || null, protocolo_id: p.id, nome: nomeArq,
          tipo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          caminho: pub, descricao: `Relatório Técnico de Vistoria nº ${numero} (gerado no SAD)`, data_recebimento: dataRec,
        }
        // via anterior: o registro que aponta para a última cópia salva
        const { data: antigo } = ultimaVia
          ? await supabase.from('documentos_recebidos').select('id').eq('caminho', ultimaVia).maybeSingle()
          : { data: null }
        const { error: e3 } = antigo
          ? await supabase.from('documentos_recebidos').update(reg).eq('id', (antigo as { id: number }).id)
          : await supabase.from('documentos_recebidos').insert({ ...reg, criado_em: hoje.toISOString() })
        if (e3) avisos.push('dossiê: ' + e3.message)
        else if (ultimaVia && ultimaVia !== pub) {
          // apaga o arquivo da via anterior (só se for uma cópia gerada aqui)
          const velho = decodeURIComponent(ultimaVia.split('/documentos/')[1] || '')
          if (velho.startsWith('vistorias/relatorios/')) await supabase.storage.from('documentos').remove([velho])
        }
      }
      if (avisos.length) alert('O Word foi baixado, mas não consegui salvar tudo no SAD: ' + avisos.join('; '))
      onClose()
    } catch (e) {
      alert('Não foi possível gerar o relatório: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setGerando(false)
    }
  }

  const toggleAssinante = (id: string) => setAssinantes(prev =>
    prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id])

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFoto} />
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b">
          <div className="min-w-0">
            <span className="text-xs text-text-secondary font-mono">Protocolo {numero}</span>
            <h2 className="text-lg font-bold truncate">Relatório Técnico de Vistoria</h2>
            <p className="text-xs text-text-secondary truncate">{pessoa?.nome || p.pessoa_nome} — {p.assunto}</p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded"><X size={20} /></button>
        </div>

        {carregando ? <div className="p-8 text-center text-sm text-text-secondary">Carregando…</div> : (
        <div className="overflow-y-auto p-4 space-y-4 text-sm">
          {ultimaVia && (
            <p className="text-xs text-text-secondary">Já existe um relatório gerado para este protocolo: <a href={ultimaVia} target="_blank" rel="noreferrer" className="text-primary-btn underline">abrir a última via</a>.</p>
          )}
          {risco && (
            <p className="text-xs font-bold text-error-expired bg-error-expired/5 border border-error-expired/20 rounded p-2">Risco informado no aplicativo: {risco.replace('Nível de risco: ', '')}</p>
          )}
          {!temOcorrencia && (
            <p className="text-xs text-yellow-700 bg-yellow-50 border border-yellow-200 rounded p-2">
              Esta vistoria ainda não chegou do aplicativo. Os dados abaixo vieram do cadastro do protocolo — confira e complete à mão.
            </p>
          )}

          {/* Identificação */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2"><label className={lbl}>Ocorrência *</label>
              <input className={inp} value={ocorrencia} onChange={e => setOcorrencia(e.target.value)} placeholder="ex.: Muro inclinado com risco de tombamento" /></div>
            {!varios && <div><label className={lbl}>Endereço *</label><input className={inp} value={endereco} onChange={e => setEndereco(e.target.value)} /></div>}
            {!varios && <div><label className={lbl}>Bairro / Comunidade</label><input className={inp} value={bairro} onChange={e => setBairro(e.target.value)} /></div>}
            <div><label className={lbl}>Município/UF</label><input className={inp} value={municipio} onChange={e => setMunicipio(e.target.value)} /></div>
            {!varios && <div><label className={lbl}>Coordenadas</label><input className={inp} value={coordenadas} onChange={e => setCoordenadas(e.target.value)} placeholder="-3.358800, -64.711000" /></div>}
            <div className="md:col-span-2"><label className={lbl}>Pessoas afetadas</label>
              <input className={inp} value={afetadas} onChange={e => setAfetadas(e.target.value)} placeholder="ex.: 04 pessoas – 01 família" /></div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-text-secondary">{varios ? 'Cada imóvel tem endereço, situação, risco e fotos próprios. Objeto, Recomendações e Conclusão saem uma vez só.' : 'Mais de um endereço no mesmo pedido? Inclua os outros aqui.'}</p>
            {locais.length < MAX_LOCAIS && (
              <button type="button" onClick={adicionarLocal} className="flex items-center gap-1 px-3 py-1 rounded border border-gray-200 text-xs hover:bg-gray-50 shrink-0"><Plus size={13} /> Adicionar outro endereço</button>
            )}
          </div>

          {varios && locais.map((l, i) => (
            <div key={l.slot} className="border border-primary-btn/30 rounded p-3 space-y-3">
              <div className="flex items-center justify-between">
                <b className="text-sm">Imóvel {i + 1}</b>
                <button type="button" onClick={() => removerLocal(i)} className="flex items-center gap-1 text-xs text-error-expired hover:underline"><Trash2 size={12} /> Tirar este imóvel</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div><label className={lbl}>Endereço *</label><input className={inp} value={l.endereco} onChange={e => setLocal(i, { endereco: e.target.value })} /></div>
                <div><label className={lbl}>Bairro / Comunidade</label><input className={inp} value={l.bairro} onChange={e => setLocal(i, { bairro: e.target.value })} /></div>
                <div><label className={lbl}>Morador / responsável</label><input className={inp} value={l.morador} onChange={e => setLocal(i, { morador: e.target.value })} /></div>
                <div><label className={lbl}>CPF</label><input className={inp} value={l.cpf} onChange={e => setLocal(i, { cpf: e.target.value })} /></div>
                <div><label className={lbl}>Coordenadas</label><input className={inp} value={l.coordenadas} onChange={e => setLocal(i, { coordenadas: e.target.value })} placeholder="-3.358800, -64.711000" /></div>
                <div><label className={lbl}>Data da vistoria</label><input type="date" className={inp} value={l.dataVistoria} onChange={e => setLocal(i, { dataVistoria: e.target.value })} /></div>
                <div><label className={lbl}>Pessoas afetadas</label><input className={inp} value={l.afetadas} onChange={e => setLocal(i, { afetadas: e.target.value })} placeholder="ex.: 04 pessoas – 01 família" /></div>
                <div><label className={lbl}>Grau de risco</label><input className={inp} value={l.risco} onChange={e => setLocal(i, { risco: e.target.value })} placeholder="ex.: Alto – risco iminente" /></div>
              </div>
              <div><label className={lbl}>Anotações de campo deste imóvel (a IA usa)</label>
                <textarea rows={2} className={inp} value={l.anotacoes} onChange={e => setLocal(i, { anotacoes: e.target.value })} /></div>
              <div><div className="flex items-center justify-between"><label className={lbl}>Situação constatada deste imóvel *</label>{botaoIALocal(i)}</div>
                <textarea rows={5} className={inp} value={l.situacao} onChange={e => setSituacaoLocal(i, e.target.value)} /></div>
              <div><label className={lbl}>Fotos deste imóvel (até {FOTOS_POR_LOCAL})</label><GradeFotos slot={l.slot} n={quadrosDe(l.slot).n} fotos={fotos} enviando={enviandoFoto} onEscolher={escolherFoto} onRemover={removerFoto} onLegenda={salvarLegenda} /></div>
            </div>
          ))}

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div><label className={lbl}>Visto</label>
              <select className={inp} value={vistoId} onChange={e => setVistoId(e.target.value)}>
                {VISTOS.map(v => <option key={v.id} value={v.id}>{v.id === 'edivilson' ? 'Edivilson (Secretário)' : 'Welliton (Adjunto)'}</option>)}
              </select></div>
            {!varios && <div><label className={lbl}>Data da vistoria</label>
              <input type="date" className={inp} value={dataVistoria} onChange={e => setDataVistoria(e.target.value)} /></div>}
            <div><label className={lbl}>Data de emissão</label>
              <input type="date" className={inp} value={dataEmissao} onChange={e => setDataEmissao(e.target.value)} /></div>
            <div><label className={lbl}>Assinam</label>
              <div className="flex flex-col gap-1 pt-1">
                {SERVIDORES.map(s => (
                  <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={assinantes.includes(s.id)} onChange={() => toggleAssinante(s.id)} /> {s.nome.split(' ')[0]}
                  </label>
                ))}
              </div></div>
          </div>

          <div><label className={lbl}>Anotações da equipe em campo (a IA usa em todas as seções)</label>
            <textarea rows={3} className={inp} value={anotacoes} onChange={e => setAnotacoes(e.target.value)}
              placeholder="ex.: muro inclinado uns 15 graus; água da caixa do vizinho escorre no terreno; 4 moradores" /></div>

          <div className="flex items-center justify-between">
            <p className="text-[11px] text-text-secondary">Texto entre <b>**asteriscos**</b> sai em negrito. Deixe uma linha em branco entre os parágrafos.</p>
            <button type="button" onClick={refazer} className="flex items-center gap-1 text-xs text-primary-btn hover:underline shrink-0"><RotateCcw size={12} /> Refazer textos</button>
          </div>

          <div><div className="flex items-center justify-between"><label className={lbl}>1. Objeto</label>{botaoIA('objeto')}</div>
            <textarea rows={3} className={inp} value={objeto} onChange={e => setObjeto(e.target.value)} /></div>
          <div><div className="flex items-center justify-between"><label className={lbl}>{varios ? '2. Situação constatada — texto geral, antes dos imóveis (opcional)' : '2. Situação constatada e análise *'}</label>{botaoIA('situacao')}</div>
            <textarea rows={8} className={inp} value={situacao} onChange={e => setSituacao(e.target.value)}
              placeholder="Escreva o que foi visto ou use “Escrever com IA” a partir das anotações." /></div>

          {/* Recomendações */}
          <div className="border border-gray-200 rounded p-3 space-y-3">
            <label className={lbl}>3. Recomendações — encaminhar para</label>
            <div className="flex flex-wrap gap-2">
              {ORGAOS.map(o => (
                <button key={o.sigla} type="button" onClick={() => alternar(o.sigla)} title={o.nome}
                  className={`px-2 py-1 rounded border text-xs ${marcado(o.sigla) ? 'bg-primary-btn text-white border-primary-btn font-bold' : 'border-gray-200 text-text-secondary hover:bg-gray-50'}`}>
                  {o.sigla === 'GABINETE' ? 'Gabinete do Prefeito' : o.sigla === 'DEFENSORIA' ? 'Defensoria Pública' : o.sigla === 'AMAZONAS ENERGIA' ? 'Amazonas Energia' : o.sigla}
                </button>
              ))}
              {orgaos.filter(o => o.sigla === 'OUTRO').map(o => (
                <span key={o.nome} className="px-2 py-1 rounded border text-xs bg-primary-btn text-white border-primary-btn font-bold flex items-center gap-1">
                  {o.nome}<button type="button" onClick={() => tirarOutro(o.nome)} title="Tirar"><X size={11} /></button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input className={inp} value={outroOrgao} onChange={e => setOutroOrgao(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOutro() } }}
                placeholder="Outro órgão — escreva o nome completo e a sigla (ex.: Secretaria Municipal de Saúde – SEMSA)" />
              <button type="button" onClick={addOutro} className="flex items-center gap-1 px-3 rounded border border-gray-200 text-xs hover:bg-gray-50"><Plus size={13} /> Incluir</button>
            </div>
            <div><label className={lbl}>Outras medidas (uma por linha)</label>
              <textarea rows={2} className={inp} value={outrasMedidas} onChange={e => mudarMedidas(e.target.value)}
                placeholder="ex.: Isolamento preventivo da área próxima ao muro" /></div>
            <div><div className="flex items-center justify-between"><label className={lbl}>Como sai no relatório (um item por linha)</label>{botaoIA('recomendacoes')}</div>
              <textarea rows={5} className={inp} value={recomendacoes} onChange={e => setRecomendacoes(e.target.value)} /></div>
          </div>

          <div><div className="flex items-center justify-between"><label className={lbl}>4. Conclusão</label>{botaoIA('conclusao')}</div>
            <textarea rows={5} className={inp} value={conclusao} onChange={e => setConclusao(e.target.value)} /></div>
          <p className="text-[11px] text-text-secondary">A IA só reescreve o que está no texto e nas anotações — confira sempre antes de baixar.</p>

          {/* Fotos */}
          <div>
            <div className="flex items-center justify-between"><label className={lbl}>{varios ? `Fotos (${fotosUsadas.length}) — cada imóvel tem as suas, no quadro dele acima` : `Fotos do anexo (${fotosUsadas.length} de até ${MAX_FOTOS})`}</label>
              {fotos.some(f => (f.legenda || '').trim()) && (
                <button type="button" onClick={corrigirLegendas} disabled={iaOcupada !== null}
                  className="flex items-center gap-1 text-[11px] text-purple-700 hover:underline font-bold disabled:opacity-50">
                  <Sparkles size={12} /> {iaOcupada === 'legendas' ? 'Corrigindo…' : 'Corrigir legendas com IA'}
                </button>
              )}</div>
            {!varios && <GradeFotos slot={0} n={quadrosDe(0).n} fotos={fotos} enviando={enviandoFoto} onEscolher={escolherFoto} onRemover={removerFoto} onLegenda={salvarLegenda} />}
            <p className="text-[11px] text-text-secondary mt-1">Cada página do anexo leva 4 fotos.</p>
          </div>
        </div>
        )}

        <div className="p-4 border-t flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[11px] text-text-secondary">{faltando.length ? <span className="text-yellow-700">Falta: {faltando.join(', ')}.</span> : 'O Word gerado fica salvo no dossiê da pessoa e aparece neste protocolo.'}</p>
          <div className="flex gap-2">
            <button onClick={salvarRascunho} disabled={carregando} className="px-4 py-2 border rounded-lg text-sm">Salvar rascunho</button>
            <button onClick={gerar} disabled={gerando || carregando}
              className="flex items-center gap-2 px-4 py-2 bg-primary-btn text-white rounded-lg font-bold text-sm disabled:opacity-50">
              <FileDown size={16} /> {gerando ? 'Gerando...' : 'Baixar Word'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
