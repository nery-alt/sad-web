import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ImagePlus, Trash2, RotateCw, RotateCcw, ArrowUp, ArrowDown, Lock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { reduzirFoto } from '../lib/laudoAlvara'
import { TIPOS_DOC, larguraPadrao, girarImagem, type DocumentoFamilia, type TipoDoc } from '../lib/documentosFamilia'

// Documentos da família (RG, CPF, CNH, cartão do banco, comprovante de residência...) anexados à ficha.
// Ficam num bucket PRIVADO: só o setor da Assistência e o Administrador Geral veem. Tudo é salvo na hora (não espera o botão Salvar).
export const BUCKET_DOCS = 'docs-familias'

const classeInput = 'w-full p-2 border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20 disabled:bg-gray-50'
const rotulo = 'block text-[11px] font-bold text-text-secondary uppercase mb-1'
const msgErro = (e: unknown) => (e as { message?: string } | null)?.message || 'erro desconhecido'

interface Props { atendimentoId: number; somenteLeitura: boolean }

export const DocumentosFamilia: React.FC<Props> = ({ atendimentoId, somenteLeitura }) => {
  const [docs, setDocs] = useState<DocumentoFamilia[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [tipoNovo, setTipoNovo] = useState<TipoDoc>('rg')
  const arquivoRef = useRef<HTMLInputElement>(null)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('atendimento_documentos').select('*').eq('atendimento_id', atendimentoId).order('ordem').order('id')
    if (error) { setErro('Não foi possível carregar os documentos: ' + error.message); setCarregando(false); return }
    const lista = (data || []) as DocumentoFamilia[]
    setDocs(lista)
    if (lista.length) {
      const { data: assinadas } = await supabase.storage.from(BUCKET_DOCS).createSignedUrls(lista.map(d => d.caminho), 3600)
      const mapa: Record<string, string> = {}
      for (const a of assinadas || []) if (a.path && a.signedUrl) mapa[a.path] = a.signedUrl
      setUrls(mapa)
    } else setUrls({})
    setCarregando(false)
  }, [atendimentoId])

  useEffect(() => { carregar() }, [carregar])

  const anexar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivos = Array.from(e.target.files || [])
    e.target.value = ''
    if (arquivos.length === 0) return
    setOcupado(true); setErro(null)
    try {
      let ordem = docs.reduce((m, d) => Math.max(m, d.ordem), 0)
      for (const f of arquivos) {
        const img = await reduzirFoto(f, 2000)
        const caminho = `${atendimentoId}/${crypto.randomUUID()}.jpg`
        const up = await supabase.storage.from(BUCKET_DOCS).upload(caminho, img, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
        const ins = await supabase.from('atendimento_documentos').insert({
          atendimento_id: atendimentoId, tipo: tipoNovo, caminho, largura_mm: larguraPadrao(tipoNovo), ordem: ++ordem,
        })
        if (ins.error) { await supabase.storage.from(BUCKET_DOCS).remove([caminho]); throw ins.error }
      }
      await carregar()
    } catch (err) {
      setErro('Não foi possível anexar: ' + msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  // muda na tela na hora; grava no banco logo em seguida
  const mudar = (id: number, campos: Partial<DocumentoFamilia>) => setDocs(l => l.map(d => d.id === id ? { ...d, ...campos } : d))
  const gravar = async (id: number, campos: Partial<DocumentoFamilia>) => {
    const { error } = await supabase.from('atendimento_documentos').update(campos).eq('id', id)
    if (error) { setErro('Não foi possível salvar: ' + error.message); await carregar() }
  }
  const trocarTipo = (d: DocumentoFamilia, tipo: TipoDoc) => {
    const campos = { tipo, largura_mm: larguraPadrao(tipo) }
    mudar(d.id, campos); void gravar(d.id, campos)
  }

  const girar = async (d: DocumentoFamilia, graus: 90 | -90) => {
    setOcupado(true); setErro(null)
    try {
      const baixado = await supabase.storage.from(BUCKET_DOCS).download(d.caminho)
      if (baixado.error || !baixado.data) throw baixado.error || new Error('arquivo não encontrado')
      const novo = await girarImagem(baixado.data, graus)
      const up = await supabase.storage.from(BUCKET_DOCS).upload(d.caminho, novo, { upsert: true, contentType: 'image/jpeg' })
      if (up.error) throw up.error
      await gravar(d.id, { corte_esq: 0, corte_dir: 0, corte_topo: 0, corte_base: 0 })   // o recorte antigo não vale mais na imagem girada
      await carregar()
    } catch (err) {
      setErro('Não foi possível girar: ' + msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  const mover = async (i: number, delta: -1 | 1) => {
    const a = docs[i], b = docs[i + delta]
    if (!a || !b) return
    // a ordem fica sequencial para a troca valer mesmo quando dois documentos têm o mesmo número
    const nova = docs.map((d, k) => ({ ...d, ordem: k + 1 }))
    nova[i].ordem = i + 1 + delta; nova[i + delta].ordem = i + 1
    setDocs([...nova].sort((x, y) => x.ordem - y.ordem))
    for (const d of nova) if (d.ordem !== docs.find(x => x.id === d.id)!.ordem) await gravar(d.id, { ordem: d.ordem })
  }

  const apagar = async (d: DocumentoFamilia) => {
    if (!window.confirm('Tirar este documento da ficha? O Administrador Geral ainda consegue restaurar.')) return
    const { error } = await supabase.from('atendimento_documentos').delete().eq('id', d.id)
    if (error) { setErro('Não foi possível apagar: ' + error.message); return }
    await carregar()
  }

  const corte = (d: DocumentoFamilia, campo: 'corte_esq' | 'corte_dir' | 'corte_topo' | 'corte_base', rot: string) => (
    <div>
      <label className={rotulo}>{rot}: {d[campo]}%</label>
      <input type="range" min={0} max={45} step={1} value={d[campo]} className="w-full" disabled={somenteLeitura}
        onChange={e => mudar(d.id, { [campo]: Number(e.target.value) })}
        onMouseUp={() => void gravar(d.id, { [campo]: d[campo] })} onTouchEnd={() => void gravar(d.id, { [campo]: d[campo] })} onKeyUp={() => void gravar(d.id, { [campo]: d[campo] })} />
    </div>
  )

  return (
    <section className="border border-gray-200 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-text-main">Documentos da família ({docs.length})</h3>
        {!somenteLeitura && (
          <div className="flex items-center gap-2">
            <select className="p-1.5 border border-gray-200 rounded text-xs" value={tipoNovo} onChange={e => setTipoNovo(e.target.value as TipoDoc)} disabled={ocupado}>
              {TIPOS_DOC.map(t => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
            </select>
            <button type="button" onClick={() => arquivoRef.current?.click()} disabled={ocupado}
              className="text-xs font-bold text-primary-btn flex items-center gap-1 disabled:opacity-40"><ImagePlus size={14} /> {ocupado ? 'Aguarde...' : 'Anexar foto'}</button>
            <input ref={arquivoRef} type="file" accept="image/*" multiple className="hidden" onChange={anexar} />
          </div>
        )}
      </div>
      <p className="text-xs text-text-secondary mb-3 flex items-start gap-1">
        <Lock size={12} className="mt-0.5 shrink-0" />
        <span>Arquivos privados: só a Assistência Social e o Administrador Geral veem. Salvam na hora. No Relatório Social saem no <b>tamanho real</b> do documento
          (o comprovante em página própria). Escolha o tipo, anexe a foto e use o recorte para tirar o fundo da foto. Aceita foto/imagem (JPG, PNG); PDF não entra no Word.</span>
      </p>
      {erro && <p className="text-error-expired text-sm mb-2">{erro}</p>}
      {carregando && <p className="text-sm text-text-secondary italic">Carregando...</p>}
      {!carregando && docs.length === 0 && <p className="text-sm text-text-secondary italic">Nenhum documento anexado.</p>}

      <div className="space-y-3">
        {docs.map((d, i) => (
          <div key={d.id} className="border border-gray-100 bg-surface-card rounded-lg p-3 grid grid-cols-1 md:grid-cols-[180px_1fr] gap-3">
            <div className="bg-white border border-gray-200 rounded flex items-center justify-center overflow-hidden min-h-24">
              {urls[d.caminho]
                ? <img src={urls[d.caminho]} alt={d.tipo} className="max-w-full max-h-48 object-contain"
                    style={{ clipPath: `inset(${d.corte_topo}% ${d.corte_dir}% ${d.corte_base}% ${d.corte_esq}%)` }} />
                : <span className="text-xs text-text-secondary">sem prévia</span>}
            </div>
            <div className="space-y-2 min-w-0">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div><label className={rotulo}>Tipo</label>
                  <select className={classeInput} value={d.tipo} onChange={e => trocarTipo(d, e.target.value as TipoDoc)}>
                    {TIPOS_DOC.map(t => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
                  </select></div>
                <div className="md:col-span-2"><label className={rotulo}>Descrição (ex.: frente, verso)</label>
                  <input className={classeInput} value={d.descricao || ''} onChange={e => mudar(d.id, { descricao: e.target.value })}
                    onBlur={() => void gravar(d.id, { descricao: (d.descricao || '').trim() || null })} /></div>
                <div><label className={rotulo}>Largura no Word (mm)</label>
                  <input type="number" min={30} max={180} className={classeInput} value={d.largura_mm}
                    onChange={e => mudar(d.id, { largura_mm: Number(e.target.value) })}
                    onBlur={() => { const v = Math.min(180, Math.max(30, Math.round(d.largura_mm || larguraPadrao(d.tipo)))); mudar(d.id, { largura_mm: v }); void gravar(d.id, { largura_mm: v }) }} /></div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {corte(d, 'corte_esq', 'Esquerda')}{corte(d, 'corte_dir', 'Direita')}{corte(d, 'corte_topo', 'Topo')}{corte(d, 'corte_base', 'Base')}
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={d.incluir_relatorio} onChange={e => { mudar(d.id, { incluir_relatorio: e.target.checked }); void gravar(d.id, { incluir_relatorio: e.target.checked }) }} />
                  Incluir no Relatório Social
                </label>
                {!somenteLeitura && (<>
                  <button type="button" onClick={() => girar(d, -90)} disabled={ocupado} title="Girar para a esquerda" className="text-text-secondary hover:text-primary-btn disabled:opacity-40"><RotateCcw size={16} /></button>
                  <button type="button" onClick={() => girar(d, 90)} disabled={ocupado} title="Girar para a direita" className="text-text-secondary hover:text-primary-btn disabled:opacity-40"><RotateCw size={16} /></button>
                  <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} title="Subir" className="text-text-secondary hover:text-primary-btn disabled:opacity-30"><ArrowUp size={16} /></button>
                  <button type="button" onClick={() => mover(i, 1)} disabled={i === docs.length - 1} title="Descer" className="text-text-secondary hover:text-primary-btn disabled:opacity-30"><ArrowDown size={16} /></button>
                  <button type="button" onClick={() => apagar(d)} className="text-xs text-error-expired flex items-center gap-1 ml-auto"><Trash2 size={13} /> Tirar</button>
                </>)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
