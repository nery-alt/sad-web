import React, { useEffect, useMemo, useState } from 'react'
import { HeartHandshake, Calendar, CheckSquare, Package, Inbox } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tarefa, AgendaItem } from '../types'

interface Props {
  tarefas: Tarefa[]
  agenda: AgendaItem[]
  onNavigate: (tab: string) => void
  onNavigateToTarefa: (tarefa: Tarefa) => void
  formatDate: (dateStr: string) => string
}

type Situacao = 'em_atendimento' | 'acompanhamento' | 'encerrado'
interface Ficha {
  id: number
  protocolo: string | null
  evento: string | null
  resp_nome: string
  situacao: Situacao
  data_visita: string | null
  vulnerabilidade: string | null
  criado_em: string
}
interface Item { atendimento_id: number; item: string; quantidade: number; data_entrega: string | null }
interface Envio { destino_numero: string | null; destino_tabela: string; enviado_em: string }

const SITUACAO_LABEL: Record<Situacao, string> = { em_atendimento: 'Em atendimento', acompanhamento: 'Acompanhamento', encerrado: 'Encerrado' }
const SITUACAO_COR: Record<Situacao, string> = {
  em_atendimento: 'bg-yellow-100 text-yellow-700', acompanhamento: 'bg-blue-100 text-blue-700', encerrado: 'bg-gray-200 text-gray-600',
}

// O servidor devolve no máximo 1000 linhas por pedido: lê em páginas.
async function lerTudo<T>(tabela: string, colunas: string, ordem: string): Promise<T[]> {
  let de = 0
  let tudo: T[] = []
  for (;;) {
    const { data, error } = await supabase.from(tabela).select(colunas).order(ordem, { ascending: false }).range(de, de + 999)
    if (error || !data) break
    tudo = tudo.concat(data as unknown as T[])
    if (data.length < 1000) break
    de += 1000
  }
  return tudo
}

export const PainelAssistencia: React.FC<Props> = ({ tarefas, agenda, onNavigate, onNavigateToTarefa, formatDate }) => {
  const [fichas, setFichas] = useState<Ficha[]>([])
  const [itens, setItens] = useState<Item[]>([])
  const [recebidas, setRecebidas] = useState<Envio[]>([])
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const [f, i, e] = await Promise.all([
        lerTudo<Ficha>('atendimentos', 'id, protocolo, evento, resp_nome, situacao, data_visita, vulnerabilidade, criado_em', 'criado_em'),
        lerTudo<Item>('atendimento_entregas', 'atendimento_id, item, quantidade, data_entrega', 'id'),
        lerTudo<Envio>('envios_setor', 'destino_numero, destino_tabela, enviado_em', 'enviado_em'),
      ])
      if (!vivo) return
      setFichas(f); setItens(i); setRecebidas(e.filter(x => x.destino_tabela === 'atendimentos'))
      setCarregando(false)
    })()
    return () => { vivo = false }
  }, [])

  const hoje = new Date()
  const hojeStr = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`

  const resumo = useMemo(() => {
    const porSit = { em_atendimento: 0, acompanhamento: 0, encerrado: 0 } as Record<Situacao, number>
    let semVisita = 0, comPendente = 0, vulneravel = 0
    const pendentes = new Map<string, { nome: string; qtd: number }>()
    const idsComPendente = new Set<number>()
    for (const f of fichas) {
      porSit[f.situacao]++
      if (!f.data_visita) semVisita++
      if (f.vulnerabilidade === 'alta' && f.situacao !== 'encerrado') vulneravel++
    }
    for (const it of itens) {
      if (it.data_entrega) continue
      idsComPendente.add(it.atendimento_id)
      const k = it.item.trim().toLowerCase()
      const atual = pendentes.get(k) || { nome: it.item, qtd: 0 }
      atual.qtd += Number(it.quantidade) || 0
      pendentes.set(k, atual)
    }
    comPendente = idsComPendente.size
    return { porSit, semVisita, comPendente, vulneravel, pendentes: [...pendentes.values()].sort((a, b) => b.qtd - a.qtd) }
  }, [fichas, itens])

  const tarefasPendentes = useMemo(() => tarefas.filter(t => t.status !== 'concluida' && t.status !== 'arquivada').slice(0, 5), [tarefas])
  const compromissos = useMemo(() =>
    agenda.filter(a => (a.data || '').slice(0, 10) >= hojeStr && !a.realizado)
      .sort((a, b) => { const da = (a.data || '').slice(0, 10); const db = (b.data || '').slice(0, 10); return da !== db ? da.localeCompare(db) : (a.horario || '').localeCompare(b.horario || '') })
      .slice(0, 5)
  , [agenda, hojeStr])

  const cartoes = [
    { rotulo: 'Famílias atendidas', valor: fichas.length, cor: 'border-primary-btn', texto: 'text-primary-btn' },
    { rotulo: 'Em atendimento', valor: resumo.porSit.em_atendimento, cor: 'border-deadline-alert', texto: 'text-deadline-alert' },
    { rotulo: 'Sem visita', valor: resumo.semVisita, cor: 'border-gray-300', texto: 'text-text-main' },
    { rotulo: 'Com item pendente', valor: resumo.comPendente, cor: 'border-error-expired', texto: 'text-error-expired' },
  ]

  return (
    <div className="p-4 h-full overflow-y-auto">
      <div className="flex justify-between items-center mb-5 flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold">Painel da Assistência Social</h1>
          <p className="text-text-secondary text-sm">Setor de Assistência Social — SEMDCEP</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-sm text-text-secondary font-medium hidden lg:block">
            {hoje.toLocaleDateString('pt-BR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
          <button onClick={() => onNavigate('Atendimentos')} className="flex items-center gap-2 bg-primary-btn text-white px-4 py-2 rounded-lg font-bold hover:opacity-90 text-sm">
            <HeartHandshake size={16} /> Abrir Atendimentos
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        {cartoes.map(c => (
          <button key={c.rotulo} onClick={() => onNavigate('Atendimentos')}
            className={`bg-white p-4 rounded-xl shadow-sm border-l-4 ${c.cor} text-left hover:shadow-md transition-shadow`}>
            <p className="text-xs font-bold text-text-secondary uppercase">{c.rotulo}</p>
            <p className={`text-3xl font-bold mt-1 ${c.texto}`}>{carregando ? '…' : c.valor}</p>
          </button>
        ))}
      </div>

      {!carregando && resumo.vulneravel > 0 && (
        <div className="mb-5 bg-error-expired/10 border border-error-expired/20 p-3 rounded-xl flex items-center justify-between">
          <p className="text-sm font-bold text-error-expired">{resumo.vulneravel} família(s) com vulnerabilidade alta ainda em atendimento</p>
          <button onClick={() => onNavigate('Atendimentos')} className="text-xs font-bold bg-error-expired text-white px-3 py-1.5 rounded-lg hover:opacity-90">Ver</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
          <h3 className="font-bold text-sm mb-3 flex items-center gap-2"><HeartHandshake size={16} className="text-primary-btn" /> Atendimentos recentes</h3>
          {fichas.length === 0 ? <p className="text-text-secondary text-sm italic">{carregando ? 'Carregando...' : 'Nenhum atendimento ainda.'}</p> : (
            <div className="space-y-2">
              {fichas.slice(0, 6).map(f => (
                <button key={f.id} onClick={() => onNavigate('Atendimentos')} className="w-full text-left border border-gray-100 rounded-lg p-2 hover:border-primary-btn/40">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm">{f.resp_nome}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${SITUACAO_COR[f.situacao]}`}>{SITUACAO_LABEL[f.situacao].toUpperCase()}</span>
                  </div>
                  <p className="text-xs text-text-secondary">{f.protocolo || 'sem processo'} · {f.evento || 'sem evento'}</p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
            <h3 className="font-bold text-sm mb-3 flex items-center gap-2"><Package size={16} className="text-primary-btn" /> Itens pendentes de entrega</h3>
            {resumo.pendentes.length === 0 ? <p className="text-text-secondary text-sm italic">{carregando ? 'Carregando...' : 'Nenhum item pendente.'}</p> : (
              <div className="flex gap-2 flex-wrap text-xs">
                {resumo.pendentes.map(i => (
                  <span key={i.nome} className="bg-yellow-50 border border-yellow-200 text-yellow-800 rounded-full px-3 py-1"><b>{i.qtd}</b> {i.nome}</span>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
            <h3 className="font-bold text-sm mb-3 flex items-center gap-2"><Inbox size={16} className="text-primary-btn" /> Recebidas da Vistoria</h3>
            {recebidas.length === 0 ? <p className="text-text-secondary text-sm italic">{carregando ? 'Carregando...' : 'Nenhuma ficha recebida da Vistoria.'}</p> : (
              <div className="space-y-1 text-sm">
                {recebidas.slice(0, 5).map((r, i) => (
                  <p key={i}><b>{r.destino_numero || 'ficha'}</b> <span className="text-xs text-text-secondary">· enviada em {new Date(r.enviado_em).toLocaleDateString('pt-BR')}</span></p>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-sm flex items-center gap-2"><CheckSquare size={16} className="text-primary-btn" /> Tarefas pendentes</h3>
            <button onClick={() => onNavigate('Tarefas')} className="text-xs font-bold text-primary-btn">Ver todas</button>
          </div>
          {tarefasPendentes.length === 0 ? <p className="text-text-secondary text-sm italic">Nenhuma tarefa pendente.</p> : (
            <div className="space-y-2">
              {tarefasPendentes.map(t => (
                <button key={t.id} onClick={() => onNavigateToTarefa(t)} className="w-full text-left border border-gray-100 rounded-lg p-2 hover:border-primary-btn/40">
                  <p className="text-sm font-bold">{t.titulo}</p>
                  {t.prazo && <p className="text-xs text-text-secondary">Prazo: {formatDate(t.prazo)}</p>}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-sm flex items-center gap-2"><Calendar size={16} className="text-primary-btn" /> Próximos compromissos</h3>
            <button onClick={() => onNavigate('Agenda')} className="text-xs font-bold text-primary-btn">Ver agenda</button>
          </div>
          {compromissos.length === 0 ? <p className="text-text-secondary text-sm italic">Nenhum compromisso marcado.</p> : (
            <div className="space-y-2">
              {compromissos.map(a => (
                <div key={a.id} className="border border-gray-100 rounded-lg p-2">
                  <p className="text-sm font-bold">{a.titulo}</p>
                  <p className="text-xs text-text-secondary">{formatDate(a.data)}{a.horario ? ` às ${a.horario}` : ''}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
