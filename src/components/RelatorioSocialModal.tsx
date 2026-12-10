import React, { useEffect, useMemo, useRef, useState } from 'react'
import { X, FileDown, ImagePlus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { recortarFoto, reduzirFoto } from '../lib/laudoAlvara'
import { prepararDocumento, legendaDoc, type DocumentoFamilia, type DocumentoRel } from '../lib/documentosFamilia'
import { BUCKET_DOCS } from './DocumentosFamilia'
import {
  VISTOS, SIGNATARIOS_SOCIAL, ASPECTO_FOTO_SOCIAL, ajeitarTexto, montarRascunho, montarIdentificacao, gerarRelatorioSocial, nomeArquivoRelatorioSocial, pendenciasSocial,
  type AtendimentoSocial, type MembroSocial, type EntregaSocial, type EncaminhamentoSocial, type GrupoSocial, type SecaoSocial,
} from '../lib/relatorioSocial'

interface Props {
  atendimento: AtendimentoSocial
  membros: MembroSocial[]
  entregas: EntregaSocial[]
  encs: EncaminhamentoSocial[]
  grupos: GrupoSocial[]
  onClose: () => void
}

interface FotoLocal { id: number; arquivo: Blob; url: string; legenda: string }

const MAX_FOTOS = 8
const hojeISO = () => new Date().toLocaleDateString('sv-SE')
const inp = 'w-full p-2 border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20'
const lbl = 'block text-xs font-bold text-text-secondary uppercase mb-1'
const ajeitarLegenda = (t: string) => {
  const s = t.trim().replace(/\s+/g, ' ')
  if (!s) return s
  const c = s.charAt(0).toUpperCase() + s.slice(1)
  return /[.!?)]$/.test(c) ? c : c + '.'
}
let seqFoto = 0

export const RelatorioSocialModal: React.FC<Props> = ({ atendimento: a, membros, entregas, encs, grupos, onClose }) => {
  // o número do relatório é o do protocolo da ficha (ex.: 005/2026-AS); ela pode trocar se precisar
  const [numero, setNumero] = useState((a.protocolo || '').trim())
  const [hora, setHora] = useState('')
  const [dataEmissao, setDataEmissao] = useState(hojeISO())
  const [vistoId, setVistoId] = useState(VISTOS[1].id)               // Adjunto como padrão (assinou os últimos)
  const [assinam, setAssinam] = useState<string[]>(['barbara'])
  const [secoes, setSecoes] = useState<SecaoSocial[]>(() => montarRascunho(a, membros, entregas, encs, grupos))
  const [fotos, setFotos] = useState<FotoLocal[]>([])
  const [gerando, setGerando] = useState(false)
  const arquivoRef = useRef<HTMLInputElement>(null)
  // documentos da família anexados à ficha (privados): o que estiver marcado sai no tamanho real, em anexo
  const [docs, setDocs] = useState<DocumentoFamilia[]>([])
  const [docsMarcados, setDocsMarcados] = useState<Set<number>>(new Set())
  const [docsErro, setDocsErro] = useState<string | null>(null)
  useEffect(() => {
    if (!a.id) return
    let ativo = true
    ;(async () => {
      const { data, error } = await supabase.from('atendimento_documentos').select('*').eq('atendimento_id', a.id!).order('ordem').order('id')
      if (!ativo) return
      if (error) { setDocsErro(error.message); return }
      const lista = (data || []) as DocumentoFamilia[]
      setDocs(lista); setDocsMarcados(new Set(lista.filter(d => d.incluir_relatorio).map(d => d.id)))
    })()
    return () => { ativo = false }
  }, [a.id])

  const visitou = !!a.data_visita   // sem data de visita na ficha o relatório sai como "Atendimento social", sem data nem hora
  // o que ainda impede de baixar (nunca sai Word com pendência): número em branco e trechos [[ ]]
  const pendencias = useMemo(() => {
    const equipe = SIGNATARIOS_SOCIAL.filter(s => assinam.includes(s.id))
    const lista = pendenciasSocial(montarIdentificacao(a, membros, { hora, equipe, dataVisita: a.data_visita }), secoes.map(s => s.texto))
    return numero.trim() ? lista : ['número do relatório', ...lista]
  }, [a, membros, hora, assinam, secoes, numero])

  const toggleAssina = (id: string) => setAssinam(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id])

  const onFotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arqs = Array.from(e.target.files || [])
    e.target.value = ''
    const vagas = MAX_FOTOS - fotos.length
    const novas: FotoLocal[] = []
    for (const f of arqs.slice(0, Math.max(0, vagas))) {
      try {
        const reduzida = await reduzirFoto(f)
        novas.push({ id: ++seqFoto, arquivo: reduzida, url: URL.createObjectURL(reduzida), legenda: '' })
      } catch {
        alert(`Não foi possível ler a foto ${f.name}.`)
      }
    }
    if (arqs.length > vagas) alert(`O anexo aceita até ${MAX_FOTOS} fotos; as demais ficaram de fora.`)
    setFotos(l => [...l, ...novas])
  }
  const tirarFoto = (id: number) => setFotos(l => {
    const f = l.find(x => x.id === id)
    if (f) URL.revokeObjectURL(f.url)
    return l.filter(x => x.id !== id)
  })

  const gerar = async () => {
    if (assinam.length === 0) { alert('Marque quem assina o relatório.'); return }
    setGerando(true)
    try {
      const equipe = SIGNATARIOS_SOCIAL.filter(s => assinam.includes(s.id))
      const [hh, mm] = hora.split(':')
      const fotosRel = []
      for (const f of fotos) fotosRel.push({ bytes: await recortarFoto(f.arquivo, ASPECTO_FOTO_SOCIAL, 1600), legenda: ajeitarLegenda(f.legenda) })
      const documentos: DocumentoRel[] = []
      for (const d of docs.filter(x => docsMarcados.has(x.id))) {
        const baixado = await supabase.storage.from(BUCKET_DOCS).download(d.caminho)
        if (baixado.error || !baixado.data) throw new Error(`não consegui abrir o documento "${legendaDoc(d)}"`)
        documentos.push(await prepararDocumento(baixado.data, d))
      }
      const doc = await gerarRelatorioSocial({
        numero: numero.trim(),
        solicitante: a.resp_nome.trim().toUpperCase(),
        ocorrencia: ajeitarTexto((a.evento || '').trim()) || 'Atendimento social',
        identificacao: montarIdentificacao(a, membros, { hora: visitou && hora ? `${hh}h${mm}min` : '', equipe, dataVisita: a.data_visita }),
        secoes,
        // com duas pessoas, a primeira da lista sai à direita: a assistente social fica à esquerda
        assinantes: [...equipe].reverse(),
        visto: VISTOS.find(v => v.id === vistoId)!,
        dataEmissao,
        fotos: fotosRel,
        documentos,
        responsavelDoc: [a.resp_cpf, a.resp_rg].map(x => (x || '').trim()).filter(Boolean).join(' / '),
        dataVisita: a.data_visita,
      })
      const url = URL.createObjectURL(doc)
      const link = document.createElement('a')
      link.href = url; link.download = nomeArquivoRelatorioSocial(dataEmissao, numero, a.resp_nome)
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (err) {
      alert('Não foi possível gerar o relatório: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setGerando(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-4xl rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-surface-card shrink-0">
          <h2 className="text-lg font-bold">Relatório Social — {a.resp_nome}</h2>
          <button onClick={onClose} className="text-text-secondary hover:text-text-main"><X size={18} /></button>
        </div>

        <div className="p-5 overflow-y-auto min-h-0 flex-1 space-y-4">
          <p className="text-sm text-text-secondary">
            O texto abaixo é um rascunho montado com os dados da ficha. Ajuste o que quiser aqui ou no Word depois.
            O que não tiver informação na ficha simplesmente não aparece no documento. Se faltar algo indispensável, aparece em vermelho no pé da tela e o botão só libera depois que você completar.
          </p>
          <p className="text-xs text-text-secondary">
            {visitou
              ? <>Visita registrada na ficha em <b>{a.data_visita!.split('-').reverse().join('/')}</b>: o relatório sai com data e hora da visita.</>
              : <>Ficha <b>sem data de visita</b>: o relatório sai como <b>Atendimento social</b>, sem data nem hora de visita. Se houve visita, preencha a data da visita na ficha.</>}
          </p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><label className={lbl}>Nº do relatório</label>
              <input className={inp} value={numero} onChange={e => setNumero(e.target.value)} placeholder="ex.: 005/2026-AS" /></div>
            {visitou && <div><label className={lbl}>Hora da visita</label>
              <input type="time" className={inp} value={hora} onChange={e => setHora(e.target.value)} /></div>}
            <div><label className={lbl}>Data de emissão</label>
              <input type="date" className={inp} value={dataEmissao} onChange={e => setDataEmissao(e.target.value)} /></div>
            <div><label className={lbl}>Visto</label>
              <select className={inp} value={vistoId} onChange={e => setVistoId(e.target.value)}>
                {VISTOS.map(v => <option key={v.id} value={v.id}>{v.id === 'edivilson' ? 'Edivilson (Secretário)' : 'Welliton (Adjunto)'}</option>)}
              </select></div>
          </div>
          <div>
            <label className={lbl}>Assinam</label>
            <div className="flex gap-6 flex-wrap">
              {SIGNATARIOS_SOCIAL.map(s => (
                <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={assinam.includes(s.id)} onChange={() => toggleAssina(s.id)} /> {s.nome}
                </label>
              ))}
            </div>
          </div>

          {secoes.map((s, i) => (
            <div key={s.titulo}>
              <label className={lbl}>{i + 1}. {s.titulo}</label>
              {s.titulo.startsWith('Análise') && <p className="text-[11px] text-text-secondary mb-1">Escreva aqui a sua análise técnica: impactos emocionais, direitos comprometidos (moradia, segurança, proteção social) e se a vulnerabilidade é temporária ou permanente. Esta orientação não sai no documento.</p>}
              <textarea rows={Math.min(12, Math.max(4, s.texto.split('\n').length + 1))} className={inp + ' leading-relaxed'}
                value={s.texto} onChange={e => setSecoes(l => l.map((x, k) => k === i ? { ...x, texto: e.target.value } : x))} />
            </div>
          ))}
          <p className="text-[11px] text-text-secondary">Cada linha vira um parágrafo. Linha começando com "-" vira marcador.</p>

          <div>
            <div className="flex items-center justify-between">
              <label className={lbl}>Fotos do anexo ({fotos.length} de até {MAX_FOTOS})</label>
              <button type="button" onClick={() => arquivoRef.current?.click()} disabled={fotos.length >= MAX_FOTOS}
                className="flex items-center gap-1 text-xs font-bold text-primary-btn disabled:opacity-40"><ImagePlus size={13} /> Escolher fotos</button>
              <input ref={arquivoRef} type="file" accept="image/*" multiple className="hidden" onChange={onFotos} />
            </div>
            {fotos.length === 0 && <p className="text-sm text-text-secondary italic">Sem fotos: o anexo não entra no Word.</p>}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {fotos.map((f, k) => (
                <div key={f.id} className="border border-gray-200 rounded p-2 flex flex-col gap-2">
                  <div className="text-[11px] font-bold text-text-secondary">Foto {String(k + 1).padStart(2, '0')}</div>
                  <img src={f.url} alt={`Foto ${k + 1}`} className="w-full aspect-[4/3] object-cover rounded" />
                  <input className="w-full p-1 border border-gray-200 rounded text-xs" placeholder="Legenda (ex.: Frente da residência)"
                    value={f.legenda} onChange={e => setFotos(l => l.map(x => x.id === f.id ? { ...x, legenda: e.target.value } : x))} />
                  <button type="button" onClick={() => tirarFoto(f.id)} className="text-xs text-error-expired flex items-center gap-1"><Trash2 size={12} /> Tirar</button>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-text-secondary mt-1">As fotos ficam só neste computador, dentro do Word: não são enviadas para o servidor do sistema.</p>
          </div>

          <div>
            <label className={lbl}>Documentos da família (anexo no tamanho real)</label>
            {docsErro && <p className="text-sm text-error-expired">Não foi possível carregar os documentos: {docsErro}</p>}
            {docs.length === 0 && !docsErro && <p className="text-sm text-text-secondary italic">Nenhum documento anexado à ficha. Para incluir RG, CPF, comprovante ou cartão do banco, abra a ficha e anexe em "Documentos da família".</p>}
            <div className="space-y-1">
              {docs.map(d => (
                <label key={d.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={docsMarcados.has(d.id)}
                    onChange={() => setDocsMarcados(s => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n })} />
                  {legendaDoc(d)} <span className="text-[11px] text-text-secondary">({d.largura_mm} mm{d.tipo === 'comprovante' ? ', página própria' : ''})</span>
                </label>
              ))}
            </div>
            {docs.length > 0 && <p className="text-[11px] text-text-secondary mt-1">Os marcados saem numa página de anexo, cada um no tamanho do documento ({docs.some(d => d.tipo === 'comprovante') ? 'o comprovante em página própria' : 'cartões dois por linha'}).</p>}
          </div>
        </div>

        <div className="p-4 border-t flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[11px] text-text-secondary">{pendencias.length > 0
            ? <span className="text-error-expired font-bold">Falta completar: {pendencias.join('; ')}.</span>
            : 'Tudo certo para baixar.'}</p>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 border rounded-lg text-sm">Fechar</button>
            <button onClick={gerar} disabled={gerando || pendencias.length > 0}
              className="flex items-center gap-2 px-4 py-2 bg-primary-btn text-white rounded-lg font-bold text-sm disabled:opacity-50">
              <FileDown size={16} /> {gerando ? 'Gerando...' : 'Baixar Word'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
