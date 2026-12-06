import React, { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from './lib/supabase'
import { Login } from './components/Login'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { Dashboard } from './components/Dashboard'
import { PainelAssistencia } from './components/PainelAssistencia'
import { Pessoas } from './components/Pessoas'
import { Protocolos } from './components/Protocolos'
import { DocumentosRecebidos } from './components/DocumentosRecebidos'
import { DocumentosGerados } from './components/DocumentosGerados'
import { Tarefas } from './components/Tarefas'
import { Agenda } from './components/Agenda'
import { BuscaGlobal } from './components/BuscaGlobal'
import { Configuracoes } from './components/Configuracoes'
import { MapaOcorrencias } from './components/MapaOcorrencias'
import { SituacaoEmergencia } from './components/SituacaoEmergencia'
import { Usuarios } from './components/Usuarios'
import { Alvaras } from './components/Alvaras'
import { Comunidades } from './components/Comunidades'
import { GraficoFocos } from './components/GraficoFocos'
import { NivelDosRios } from './components/nivel-dos-rios'
import { Atendimentos } from './components/Atendimentos'
import type {
  Pessoa,
  Protocolo,
  DocumentoRecebido,
  DocumentoGerado,
  Tarefa,
  AgendaItem,
  Config,
  Movimentacao,
  Encaminhamento,
} from './types'
import type { Session, RealtimeChannel } from '@supabase/supabase-js'

const BUCKET = 'documentos'

const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null)
  const [loadingAuth, setLoadingAuth] = useState(true)
  const [isReadOnly, setIsReadOnly] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [verTudo, setVerTudo] = useState(false)   // Administrador (não geral) com poder de ver todos os setores
  // Setores do usuário logado (null = ainda carregando). Define quais abas aparecem no menu.
  const [setoresUsuario, setSetoresUsuario] = useState<string[] | null>(null)

  const [activeTab, setActiveTab] = useState('Dashboard')
  const [isOnline, setIsOnline] = useState(navigator.onLine)

  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [selectedPessoa, setSelectedPessoa] = useState<Pessoa | null>(null)

  const [protocolos, setProtocolos] = useState<Protocolo[]>([])
  const [selectedProtocolo, setSelectedProtocolo] = useState<Protocolo | null>(null)

  const [encaminhamentos, setEncaminhamentos] = useState<Encaminhamento[]>([])

  const [documentos, setDocumentos] = useState<DocumentoRecebido[]>([])
  const [documentosGerados, setDocumentosGerados] = useState<DocumentoGerado[]>([])

  const [tarefas, setTarefas] = useState<Tarefa[]>([])
  const [selectedTarefa, setSelectedTarefa] = useState<Tarefa | null>(null)
  const [newTarefaInit, setNewTarefaInit] = useState<Partial<Tarefa> | null>(null)

  const [agenda, setAgenda] = useState<AgendaItem[]>([])

  const [docGeradoFormOpen, setDocGeradoFormOpen] = useState(false)
  const [docGeradoFormData, setDocGeradoFormData] = useState<DocumentoGerado>({
    pessoa_id: 0, tipo: 'Ofício', titulo: '', conteudo: '', data_geracao: '', criado_em: ''
  })

  const [config, setConfig] = useState<Config>({
    nomeUsuario: '', nomeSetor: '', cargo: '', logomarca: '', assinaturaPadrao: '', cidade: '', uf: ''
  })

  const channelRef = useRef<RealtimeChannel | null>(null)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoadingAuth(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })
    return () => subscription.unsubscribe()
  }, [])

  // Descobre o nível de acesso do usuário logado (tabela perfis)
  useEffect(() => {
    if (!session) { setIsReadOnly(false); setIsAdmin(false); setVerTudo(false); return }
    const email = (session.user.email || '').toLowerCase()
    supabase.from('perfis').select('papel, poder_ver_tudo').eq('email', email).maybeSingle()
      .then(async ({ data }) => {
        if (data) {
          setIsReadOnly(data.papel === 'leitura')
          setIsAdmin(data.papel === 'admin')
          setVerTudo(data.papel === 'administrador' && !!data.poder_ver_tudo)
        } else {
          await supabase.from('perfis').insert({ email, papel: 'leitura' })
          setIsReadOnly(true)
          setIsAdmin(false)
          setVerTudo(false)
        }
      })
  }, [session])

  // Descobre em que setor o usuário trabalha (tabela membros_setor)
  useEffect(() => {
    if (!session) { setSetoresUsuario(null); return }
    const email = (session.user.email || '').toLowerCase()
    supabase.from('membros_setor').select('setores(nome)').eq('email', email)
      .then(({ data, error }) => {
        if (error || !data) { setSetoresUsuario([]); return }
        const nomes = (data as unknown as Array<{ setores: { nome: string } | null }>)
          .map(r => r.setores?.nome).filter((n): n is string => !!n)
        setSetoresUsuario(nomes)
      })
  }, [session])

  // Quem trabalha só na Assistência Social vê o painel próprio da Assistência e o menu reduzido.
  const SO_ASSISTENCIA = (setoresUsuario || []).length > 0 && (setoresUsuario || []).every(s => s === 'Assistência Social') && !isAdmin && !verTudo && !isReadOnly

  // Menu por setor: Administrador Geral e leitura veem tudo; a Assistência vê só o que usa;
  // os demais não veem Atendimentos (a não ser que também trabalhem na Assistência).
  const abasSomente = SO_ASSISTENCIA ? ['Dashboard', 'Atendimentos', 'Agenda', 'Tarefas', 'Configurações'] : undefined
  const abasOcultas = (isAdmin || verTudo || isReadOnly || (setoresUsuario || []).includes('Assistência Social')) ? undefined : ['Atendimentos']

  const fetchData = useCallback(async () => {
    const { data: p, error: pError } = await supabase.from('pessoas').select('*').order('nome')
    if (pError) console.error('Erro ao carregar pessoas:', pError)
    else if (p) setPessoas(p)

    const { data: pr, error: prError } = await supabase
      .from('protocolos')
      .select('*, pessoa:pessoas(nome, endereco, telefone, cpf, observacoes)')
      .order('criado_em', { ascending: false })
    if (prError) console.error('Erro ao carregar protocolos:', prError)
    else if (pr) setProtocolos((pr as Array<Protocolo & { pessoa: Pick<Pessoa, 'nome' | 'endereco' | 'telefone' | 'cpf' | 'observacoes'> | null }>).map(({ pessoa, ...r }) => ({
      // `pessoa` (do join) fica fora do objeto: não é coluna de protocolos e quebraria o update ao editar.
      ...r,
      historico: typeof r.historico === 'string' ? r.historico : JSON.stringify(r.historico ?? []),
      pessoa_nome: pessoa?.nome,
      pessoa_endereco: pessoa?.endereco,
      pessoa_telefone: pessoa?.telefone,
      pessoa_cpf: pessoa?.cpf,
      pessoa_observacoes: pessoa?.observacoes,
    })))

    const { data: enc, error: encError } = await supabase
      .from('encaminhamentos')
      .select('*')
      .order('criado_em', { ascending: false })
    if (encError) console.error('Erro ao carregar encaminhamentos:', encError)
    else if (enc) setEncaminhamentos(enc)

    const { data: dr } = await supabase
      .from('documentos_recebidos')
      .select('*, pessoa:pessoas(nome), protocolo:protocolos(numero)')
      .order('criado_em', { ascending: false })
    if (dr) setDocumentos((dr as Array<DocumentoRecebido & { pessoa: Pick<Pessoa, 'nome'> | null; protocolo: Pick<Protocolo, 'numero'> | null }>).map(({ pessoa, protocolo, ...r }) => ({
      ...r, pessoa_nome: pessoa?.nome, protocolo_numero: protocolo?.numero
    })))

    const { data: dg } = await supabase
      .from('documentos_gerados')
      .select('*, pessoa:pessoas(nome), protocolo:protocolos(numero)')
      .order('criado_em', { ascending: false })
    if (dg) setDocumentosGerados((dg as Array<DocumentoGerado & { pessoa: Pick<Pessoa, 'nome'> | null; protocolo: Pick<Protocolo, 'numero'> | null }>).map(({ pessoa, protocolo, ...r }) => ({
      ...r, pessoa_nome: pessoa?.nome, protocolo_numero: protocolo?.numero
    })))

    const { data: t } = await supabase
      .from('tarefas')
      .select('*, pessoa:pessoas(nome), protocolo:protocolos(numero)')
      .order('prazo')
    if (t) setTarefas((t as Array<Tarefa & { pessoa: Pick<Pessoa, 'nome'> | null; protocolo: Pick<Protocolo, 'numero'> | null }>).map(({ pessoa, protocolo, ...r }) => ({
      ...r, pessoa_nome: pessoa?.nome, protocolo_numero: protocolo?.numero
    })))

    const { data: ag } = await supabase
      .from('agenda')
      .select('*, pessoa:pessoas(nome), protocolo:protocolos(numero)')
      .order('data').order('horario')
    if (ag) setAgenda((ag as Array<AgendaItem & { pessoa: Pick<Pessoa, 'nome'> | null; protocolo: Pick<Protocolo, 'numero'> | null }>).map(({ pessoa, protocolo, ...r }) => ({
      ...r, pessoa_nome: pessoa?.nome, protocolo_numero: protocolo?.numero
    })))
  }, [])

  // A Assistência tem os dados dela (chaves "as:...") e não vê os da Vistoria.
  const prefixoConfig = SO_ASSISTENCIA ? 'as:' : ''
  const fetchConfig = useCallback(async () => {
    const { data } = await supabase.from('configuracoes').select('*')
    if (data) {
      const newConfig: Config = {
        nomeUsuario: '', nomeSetor: '', cargo: '', logomarca: '', assinaturaPadrao: '', cidade: '', uf: ''
      }
      data.forEach((item: { chave: string; valor: string }) => {
        if (!item.chave.startsWith(prefixoConfig)) return
        const chave = item.chave.slice(prefixoConfig.length)
        if (chave in newConfig) newConfig[chave as keyof Config] = item.valor
      })
      setConfig(newConfig)
    }
  }, [prefixoConfig])

  const setupRealtime = useCallback(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current)
      channelRef.current = null
    }
    const channel = supabase
      .channel(`sad-realtime-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pessoas' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'protocolos' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'encaminhamentos' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documentos_recebidos' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documentos_gerados' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tarefas' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agenda' }, () => fetchData())
      .subscribe((status) => {
        if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
          reconnectTimerRef.current = setTimeout(() => {
            setupRealtime()
            fetchData()
          }, 5000)
        }
      })
    channelRef.current = channel
  }, [fetchData])

  useEffect(() => {
    if (!session) return
    const onOnline = () => { setIsOnline(true); fetchData(); setupRealtime() }
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    fetchData()
    setupRealtime()
    const healthCheck = setInterval(() => { if (navigator.onLine) fetchData() }, 30000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      clearInterval(healthCheck)
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
      if (channelRef.current) supabase.removeChannel(channelRef.current)
    }
  }, [session, fetchData, setupRealtime])

  useEffect(() => { if (session) fetchConfig() }, [session, fetchConfig])

  const parseLocalDate = (dateStr: string) => {
    if (!dateStr) return new Date(NaN)
    return /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? new Date(dateStr + 'T00:00:00')
      : new Date(dateStr)
  }

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '-'
    try {
      const d = parseLocalDate(dateStr)
      if (isNaN(d.getTime())) return dateStr
      return d.toLocaleDateString('pt-BR')
    } catch { return dateStr }
  }

  const getPrazoStatus = (prazo: string) => {
    if (!prazo) return null
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const deadline = parseLocalDate(prazo); deadline.setHours(0, 0, 0, 0)
    const diffDays = Math.ceil((deadline.getTime() - today.getTime()) / 86400000)
    if (diffDays < 0) return { label: 'Vencido', color: 'text-error-expired bg-error-expired/10' }
    if (diffDays <= 3) return { label: 'Vencendo', color: 'text-deadline-alert bg-deadline-alert/10' }
    return { label: 'No prazo', color: 'text-success bg-success/10' }
  }

  const handleNavigate = (tab: string) => {
    setActiveTab(tab); setSelectedPessoa(null); setSelectedProtocolo(null); setSelectedTarefa(null)
  }
  const handleNavigateToTarefa = (tarefa: Tarefa) => { setActiveTab('Tarefas'); setSelectedTarefa(tarefa) }
  const handleNavigateToPessoa = (pessoaId: number) => {
    const pessoa = pessoas.find(p => p.id === pessoaId)
    if (pessoa) { setActiveTab('Pessoas / Dossiês'); setSelectedPessoa(pessoa); setSelectedProtocolo(null); setSelectedTarefa(null) }
  }
  const handleNavigateToProtocolo = (protocoloId: number) => {
    const protocolo = protocolos.find(p => p.id === protocoloId)
    if (protocolo) { setActiveTab('Protocolos'); setSelectedProtocolo(protocolo); setSelectedPessoa(null); setSelectedTarefa(null) }
  }
  const handleNewTarefaFromPessoa = (pessoaId: number) => { setNewTarefaInit({ pessoa_id: pessoaId }); setActiveTab('Tarefas') }
  const handleNewTarefaFromProtocolo = (protocoloId: number, pessoaId: number) => { setNewTarefaInit({ protocolo_id: protocoloId, pessoa_id: pessoaId }); setActiveTab('Tarefas') }

  // Bloqueia qualquer ação de escrita para perfil "somente leitura"
  const bloqueadoSomenteLeitura = () => {
    if (isReadOnly) {
      alert('Seu acesso e somente leitura. Esta acao esta desabilitada.')
      return true
    }
    return false
  }

  // Mostra o erro do banco em vez de engolir. Devolve true se houve erro.
  const falhou = (error: { message: string } | null, acao: string) => {
    if (!error) return false
    console.error(acao, error)
    alert(`Não foi possível ${acao}: ${error.message}`)
    return true
  }

  // Status da pessoa usa "em_aberto"; o protocolo usa "aberto". O resto é igual.
  const statusPessoaParaProtocolo = (s: string) => (s === 'em_aberto' ? 'aberto' : s)
  const LABEL_STATUS_PESSOA: Record<string, string> = {
    em_aberto: 'Em aberto', em_andamento: 'Em andamento', concluido: 'Concluído', arquivado: 'Arquivado',
  }

  // Espelha o status da pessoa nos protocolos dela. Confirma, porque uma pessoa pode ter vários.
  const cascatearStatusProtocolos = async (pessoaId: number, statusPessoa: string) => {
    const alvo = statusPessoaParaProtocolo(statusPessoa)
    const daPessoa = protocolos.filter(p => p.pessoa_id === pessoaId)
    if (daPessoa.length === 0 || daPessoa.every(p => p.status === alvo)) return
    const label = LABEL_STATUS_PESSOA[statusPessoa] || statusPessoa
    const quantos = daPessoa.length === 1 ? 'o protocolo desta pessoa' : `os ${daPessoa.length} protocolos desta pessoa`
    if (!window.confirm(`Aplicar o status "${label}" também a ${quantos}?`)) return
    const now = new Date().toISOString()
    setProtocolos(prev => prev.map(p => p.pessoa_id === pessoaId ? { ...p, status: alvo as Protocolo['status'] } : p))
    setSelectedProtocolo(prev => (prev && prev.pessoa_id === pessoaId) ? { ...prev, status: alvo as Protocolo['status'] } : prev)
    const { error } = await supabase.from('protocolos').update({ status: alvo, atualizado_em: now }).eq('pessoa_id', pessoaId)
    if (falhou(error, 'atualizar os protocolos da pessoa')) fetchData()
  }

  const handleSavePessoa = async (pessoa: Pessoa) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    const anterior = pessoa.id ? pessoas.find(p => p.id === pessoa.id) : null
    // Propaga o erro do Supabase para o formulário manter o rascunho em vez de fechar
    if (pessoa.id) {
      const { error } = await supabase.from('pessoas').update({ ...pessoa, atualizado_em: now }).eq('id', pessoa.id)
      if (error) throw error
      setSelectedPessoa(prev => prev?.id === pessoa.id ? { ...prev, ...pessoa, atualizado_em: now } : prev)
    } else {
      const { error } = await supabase.from('pessoas').insert({ ...pessoa, criado_em: now, atualizado_em: now })
      if (error) throw error
    }
    // Recarrega a lista na hora (não depende do realtime chegar).
    fetchData()
    // Se o status da pessoa mudou na edição, oferece espelhar nos protocolos dela.
    if (pessoa.id && anterior && anterior.status_ocorrencia !== pessoa.status_ocorrencia && pessoa.status_ocorrencia) {
      await cascatearStatusProtocolos(pessoa.id, pessoa.status_ocorrencia)
    }
  }

  const handleUpdatePessoaStatus = async (id: number, status: string) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    setPessoas(prev => prev.map(p => p.id === id ? { ...p, status_ocorrencia: status as Pessoa['status_ocorrencia'], atualizado_em: now } : p))
    setSelectedPessoa(prev => prev?.id === id ? { ...prev, status_ocorrencia: status as Pessoa['status_ocorrencia'], atualizado_em: now } : prev)
    const { error } = await supabase.from('pessoas').update({ status_ocorrencia: status, atualizado_em: now }).eq('id', id)
    if (falhou(error, 'atualizar o status da pessoa')) { fetchData(); return }
    await cascatearStatusProtocolos(id, status)
  }

  const handleDeletePessoa = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir esta pessoa e todo o seu dossiê?')) return
    const { error } = await supabase.from('pessoas').delete().eq('id', id)
    if (falhou(error, 'excluir a pessoa')) return
    setSelectedPessoa(null)
    fetchData()
  }

  const handleImportDoc = async (pessoaId: number, file: File) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date()
    const dataRec = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
    const ext = file.name.split('.').pop()?.toLowerCase() || 'bin'
    const filePath = `pessoas/${pessoaId}/${Date.now()}.${ext}`
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(filePath, file, { upsert: false })
    if (uploadError) { alert('Erro ao enviar arquivo: ' + uploadError.message); return }
    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(filePath)
    const { error } = await supabase.from('documentos_recebidos').insert({
      pessoa_id: pessoaId, protocolo_id: null, nome: file.name, tipo: file.type,
      caminho: urlData.publicUrl, descricao: '', data_recebimento: dataRec, criado_em: new Date().toISOString(),
    })
    if (falhou(error, 'registrar o documento')) return
    fetchData()
  }

  const handleImportDocGlobal = async (file: File) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date()
    const dataRec = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
    const ext = file.name.split('.').pop()?.toLowerCase() || 'bin'
    const filePath = `global/${Date.now()}.${ext}`
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(filePath, file, { upsert: false })
    if (uploadError) { alert('Erro ao enviar arquivo: ' + uploadError.message); return }
    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(filePath)
    const { error } = await supabase.from('documentos_recebidos').insert({
      pessoa_id: null, protocolo_id: null, nome: file.name, tipo: file.type,
      caminho: urlData.publicUrl, descricao: '', data_recebimento: dataRec, criado_em: new Date().toISOString(),
    })
    if (falhou(error, 'registrar o documento')) return
    fetchData()
  }

  const handleOpenFile = async (filePath: string) => {
    if (!filePath || filePath === '') return
    if (filePath.startsWith('http')) window.open(filePath, '_blank')
  }

  const handleDeleteDocumento = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Remover o registro deste documento?')) return
    // O arquivo continua guardado no armazenamento: só sai quando o Administrador Geral apagar em definitivo.
    const { error } = await supabase.from('documentos_recebidos').delete().eq('id', id)
    if (falhou(error, 'remover o documento')) return
    fetchData()
  }

  const handleNewDocGerado = (pessoa: Pessoa) => {
    setDocGeradoFormData({ pessoa_id: pessoa.id!, tipo: 'Ofício', titulo: '', conteudo: '', data_geracao: '', criado_em: '' })
    setDocGeradoFormOpen(true)
  }

  const handleEditDocGerado = (doc: DocumentoGerado) => {
    setDocGeradoFormData({ ...doc })
    setDocGeradoFormOpen(true)
  }

  const handleSaveProtocolo = async (protocolo: Protocolo) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    const { pessoa_nome, pessoa_endereco, pessoa_telefone, pessoa_cpf, pessoa_observacoes, criado_em, atualizado_em, id, ...data } = protocolo
    const historico = typeof data.historico === 'string' ? JSON.parse(data.historico || '[]') : data.historico
    const payload = { ...data, historico, data_entrada: data.data_entrada || null, prazo: data.prazo || null }
    if (protocolo.id) {
      const { error } = await supabase.from('protocolos').update({ ...payload, atualizado_em: now }).eq('id', protocolo.id)
      if (falhou(error, 'salvar o protocolo')) return
      // Atualiza o detalhe aberto na hora (sem depender do realtime).
      setSelectedProtocolo(prev => (prev && prev.id === protocolo.id) ? { ...prev, ...data, atualizado_em: now } : prev)
    } else {
      const { error } = await supabase.from('protocolos').insert({ ...payload, criado_em: now, atualizado_em: now })
      if (falhou(error, 'salvar o protocolo')) return
    }
    fetchData()
  }

  const handleDeleteProtocolo = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir este protocolo e seus vinculados?')) return
    const { error } = await supabase.from('protocolos').delete().eq('id', id)
    if (falhou(error, 'excluir o protocolo')) return
    setSelectedProtocolo(null)
    fetchData()
  }

  const handleUpdateProtocoloStatus = async (id: number, newStatus: string) => {
    if (bloqueadoSomenteLeitura()) return
    // Atualiza a tela na hora (otimista), sem depender do realtime.
    setProtocolos(prev => prev.map(p => p.id === id ? { ...p, status: newStatus as Protocolo['status'] } : p))
    if (selectedProtocolo?.id === id) setSelectedProtocolo(prev => prev ? { ...prev, status: newStatus as Protocolo['status'] } : null)
    const { error } = await supabase.from('protocolos').update({ status: newStatus, atualizado_em: new Date().toISOString() }).eq('id', id)
    // Se falhou, a tela otimista estava errada: recarrega o estado real do banco.
    if (falhou(error, 'atualizar o status do protocolo')) fetchData()
  }

  const handleAddMovimentacao = async (id: number, novaMovimentacao: string) => {
    if (bloqueadoSomenteLeitura()) return
    const protocolo = protocolos.find(p => p.id === id)
    if (!protocolo || !novaMovimentacao.trim()) return
    const historico: Movimentacao[] = JSON.parse(protocolo.historico || '[]')
    historico.unshift({ data: new Date().toISOString(), texto: novaMovimentacao })
    const { error } = await supabase.from('protocolos').update({ historico, atualizado_em: new Date().toISOString() }).eq('id', id)
    if (falhou(error, 'registrar a movimentação')) return
    if (selectedProtocolo?.id === id)
      setSelectedProtocolo(prev => prev ? { ...prev, historico: JSON.stringify(historico) } : null)
  }

  // ── Encaminhamentos ──────────────────────────────────────────────────────────────────────────────────
  const handleSaveEncaminhamento = async (enc: Encaminhamento) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    if (!enc.data_envio) { alert('Informe a data de envio do encaminhamento.'); return }
    // Datas vazias ('') são rejeitadas pelo banco: data_retorno vazia vira null.
    const { error } = await supabase.from('encaminhamentos').insert({ ...enc, data_retorno: enc.data_retorno || null, criado_em: now })
    if (falhou(error, 'salvar o encaminhamento')) return
    fetchData()
  }

  const handleDeleteEncaminhamento = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir este encaminhamento?')) return
    const { error } = await supabase.from('encaminhamentos').delete().eq('id', id)
    if (falhou(error, 'excluir o encaminhamento')) return
    fetchData()
  }

  const handleUpdateEncaminhamentoStatus = async (id: number, status: Encaminhamento['status']) => {
    if (bloqueadoSomenteLeitura()) return
    const { error } = await supabase.from('encaminhamentos').update({ status }).eq('id', id)
    if (falhou(error, 'atualizar o encaminhamento')) return
    fetchData()
  }

  const handleSaveDocumentoGerado = async (documento: DocumentoGerado) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    const { pessoa_nome, protocolo_numero, ...rest } = documento
    // data_geracao vazia ('') é rejeitada pelo banco (timestamp): usa a data/hora atual.
    const data = { ...rest, data_geracao: rest.data_geracao || now }
    // Lança o erro para o formulário continuar aberto e o texto digitado não se perder.
    const { error } = documento.id
      ? await supabase.from('documentos_gerados').update({ ...data, criado_em: now }).eq('id', documento.id)
      : await supabase.from('documentos_gerados').insert({ ...data, criado_em: now })
    if (error) throw error
    fetchData()
  }

  const handleDeleteDocumentoGerado = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir este documento gerado?')) return
    const { error } = await supabase.from('documentos_gerados').delete().eq('id', id)
    if (falhou(error, 'excluir o documento')) return
    fetchData()
  }

  const handleSaveTarefa = async (tarefa: Tarefa) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    // Só colunas reais da tabela (ao editar, o objeto traz também pessoa/protocolo do join).
    // Prazo vazio vira null: a coluna é "date" e '' é rejeitado pelo banco.
    const payload = {
      titulo: tarefa.titulo,
      descricao: tarefa.descricao || '',
      prioridade: tarefa.prioridade || 'media',
      status: tarefa.status || 'pendente',
      prazo: tarefa.prazo || null,
      pessoa_id: tarefa.pessoa_id ?? null,
      protocolo_id: tarefa.protocolo_id ?? null,
    }
    const { error } = tarefa.id
      ? await supabase.from('tarefas').update({ ...payload, atualizado_em: now }).eq('id', tarefa.id)
      : await supabase.from('tarefas').insert({ ...payload, criado_em: now, atualizado_em: now })
    if (falhou(error, 'salvar a tarefa')) return
    fetchData()
  }

  const handleToggleTarefaStatus = async (id: number, currentStatus: string) => {
    if (bloqueadoSomenteLeitura()) return
    const newStatus = currentStatus === 'concluida' ? 'pendente' : 'concluida'
    const { error } = await supabase.from('tarefas').update({ status: newStatus, atualizado_em: new Date().toISOString() }).eq('id', id)
    if (falhou(error, 'atualizar a tarefa')) return
    fetchData()
  }

  const handleDeleteTarefa = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir esta tarefa?')) return
    const { error } = await supabase.from('tarefas').delete().eq('id', id)
    if (falhou(error, 'excluir a tarefa')) return
    fetchData()
  }

  const handleSaveAgenda = async (item: AgendaItem) => {
    if (bloqueadoSomenteLeitura()) return
    const now = new Date().toISOString()
    const payload = {
      titulo: item.titulo, descricao: item.descricao || '', data: item.data,
      horario: item.horario || '', realizado: item.realizado ?? 0,
      pessoa_id: item.pessoa_id ?? null, protocolo_id: item.protocolo_id ?? null,
    }
    const { error } = item.id
      ? await supabase.from('agenda').update(payload).eq('id', item.id)
      : await supabase.from('agenda').insert({ ...payload, criado_em: now })
    if (falhou(error, 'salvar o compromisso')) return
    fetchData()
  }

  const handleToggleAgendaRealizado = async (id: number, currentRealizado: number) => {
    if (bloqueadoSomenteLeitura()) return
    const { error } = await supabase.from('agenda').update({ realizado: currentRealizado === 1 ? 0 : 1 }).eq('id', id)
    if (falhou(error, 'atualizar o compromisso')) return
    fetchData()
  }

  const handleDeleteAgenda = async (id: number) => {
    if (bloqueadoSomenteLeitura()) return
    if (!window.confirm('Excluir este compromisso?')) return
    const { error } = await supabase.from('agenda').delete().eq('id', id)
    if (falhou(error, 'excluir o compromisso')) return
    fetchData()
  }

  const handleSaveConfig = async (newConfig: Config) => {
    if (bloqueadoSomenteLeitura()) return
    for (const [chave, valor] of Object.entries(newConfig)) {
      const { error } = await supabase.from('configuracoes').upsert({ chave: prefixoConfig + chave, valor }, { onConflict: 'chave' })
      if (falhou(error, 'salvar as configurações')) return
    }
    alert('Configurações salvas com sucesso!')
    setConfig(newConfig)
  }

  const handleLogout = async () => {
    if (!window.confirm('Deseja sair do sistema?')) return
    await supabase.auth.signOut()
  }

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-400 text-sm">Carregando...</p>
        </div>
      </div>
    )
  }

  if (!session) return <Login />

  return (
    <div className="flex h-screen w-full overflow-hidden font-sans">
      <Sidebar activeTab={activeTab} onTabChange={handleNavigate} onLogout={handleLogout} isAdmin={isAdmin}
        somente={abasSomente} ocultar={abasOcultas} />
      <main className="flex-1 flex flex-col bg-main-bg overflow-hidden">
        {isReadOnly && (
          <div className="bg-deadline-alert/10 text-deadline-alert text-xs font-bold text-center py-1 shrink-0">
            Modo somente leitura — visualização apenas
          </div>
        )}
        <Topbar
          activeTab={activeTab}
          selectedPessoaNome={selectedPessoa?.nome}
          selectedProtocoloNumero={selectedProtocolo?.numero}
          isOnline={isOnline}
          userEmail={session.user.email}
        />
        <div className="flex-1 overflow-hidden">
          {activeTab === 'Dashboard' && SO_ASSISTENCIA && (
            <PainelAssistencia
              tarefas={tarefas} agenda={agenda} onNavigate={handleNavigate}
              onNavigateToTarefa={handleNavigateToTarefa} formatDate={formatDate}
            />
          )}
          {activeTab === 'Dashboard' && setoresUsuario !== null && !SO_ASSISTENCIA && (
            <Dashboard
              protocolos={protocolos} tarefas={tarefas} agenda={agenda}
              pessoas={pessoas} documentos={documentos}
              onSelectProtocolo={setSelectedProtocolo} onNavigate={handleNavigate}
              onNavigateToTarefa={handleNavigateToTarefa} formatDate={formatDate} getPrazoStatus={getPrazoStatus}
            />
          )}
          {activeTab === 'Mapa de Ocorrências' && <MapaOcorrencias />}
          {activeTab === 'Situação de Emergência' && <SituacaoEmergencia />}
          {activeTab === 'Usuários' && isAdmin && <Usuarios />}
              {activeTab === 'Alvarás' && <Alvaras />}
          {activeTab === 'Comunidades' && <Comunidades />}
          {activeTab === 'Focos de Calor' && <GraficoFocos />}
          {activeTab === 'Nível dos Rios' && <NivelDosRios />}
          {activeTab === 'Atendimentos' && <Atendimentos somenteLeitura={isReadOnly} />}
          {activeTab === 'Pessoas / Dossiês' && (
            <Pessoas
              pessoas={pessoas} protocolos={protocolos} documentos={documentos}
              documentosGerados={documentosGerados} tarefas={tarefas}
              selectedPessoa={selectedPessoa} onSelectPessoa={setSelectedPessoa}
              onSavePessoa={handleSavePessoa} onDeletePessoa={handleDeletePessoa}
              onUpdateStatus={handleUpdatePessoaStatus}
              onImportDoc={handleImportDoc} onOpenFile={handleOpenFile}
              onDeleteDoc={handleDeleteDocumento} onDeleteDocGerado={handleDeleteDocumentoGerado}
              onNewDocGerado={handleNewDocGerado} onEditDocGerado={handleEditDocGerado}
              onNewTarefa={handleNewTarefaFromPessoa} formatDate={formatDate}
            />
          )}
          {activeTab === 'Protocolos' && (
            <Protocolos
              protocolos={protocolos} pessoas={pessoas} tarefas={tarefas}
              encaminhamentos={encaminhamentos} documentos={documentos} onOpenFile={handleOpenFile}
              selectedProtocolo={selectedProtocolo} onSelectProtocolo={setSelectedProtocolo}
              onSaveProtocolo={handleSaveProtocolo} onDeleteProtocolo={handleDeleteProtocolo}
              onUpdateStatus={handleUpdateProtocoloStatus} onAddMovimentacao={handleAddMovimentacao}
              onNewTarefa={handleNewTarefaFromProtocolo}
              onSaveEncaminhamento={handleSaveEncaminhamento}
              onDeleteEncaminhamento={handleDeleteEncaminhamento}
              onUpdateEncaminhamentoStatus={handleUpdateEncaminhamentoStatus}
              formatDate={formatDate} getPrazoStatus={getPrazoStatus}
            />
          )}
          {activeTab === 'Documentos Recebidos' && (
            <DocumentosRecebidos
              documentos={documentos} pessoas={pessoas} onOpenFile={handleOpenFile}
              onDeleteDoc={(id) => handleDeleteDocumento(id)} onSelectPessoa={setSelectedPessoa}
              onNavigate={handleNavigate} onImportDoc={handleImportDocGlobal} formatDate={formatDate}
            />
          )}
          {activeTab === 'Documentos Gerados' && (
            <DocumentosGerados
              documentosGerados={documentosGerados} pessoas={pessoas} onOpenFile={handleOpenFile}
              onDeleteDocGerado={handleDeleteDocumentoGerado} onSelectPessoa={setSelectedPessoa}
              onNavigate={handleNavigate} formatDate={formatDate}
            />
          )}
          {activeTab === 'Tarefas' && (
            <Tarefas
              tarefas={tarefas} pessoas={pessoas} protocolos={protocolos}
              selectedTarefa={selectedTarefa} onSelectTarefa={setSelectedTarefa}
              onSaveTarefa={handleSaveTarefa} onToggleStatus={handleToggleTarefaStatus}
              onDeleteTarefa={handleDeleteTarefa} onNavigateToPessoa={handleNavigateToPessoa}
              onNavigateToProtocolo={handleNavigateToProtocolo} newTarefaInit={newTarefaInit}
              onClearNewTarefaInit={() => setNewTarefaInit(null)} formatDate={formatDate} getPrazoStatus={getPrazoStatus}
            />
          )}
          {activeTab === 'Agenda' && (
            <Agenda
              agenda={agenda} pessoas={pessoas} protocolos={protocolos}
              onSaveAgenda={handleSaveAgenda} onToggleRealizado={handleToggleAgendaRealizado}
              onDeleteAgenda={handleDeleteAgenda} formatDate={formatDate}
            />
          )}
          {activeTab === 'Busca Global' && (
            <BuscaGlobal
              pessoas={pessoas} protocolos={protocolos} documentos={documentos}
              documentosGerados={documentosGerados} tarefas={tarefas} agenda={agenda}
              onSelectPessoa={setSelectedPessoa} onSelectProtocolo={setSelectedProtocolo}
              onNavigate={handleNavigate} formatDate={formatDate}
            />
          )}
          {activeTab === 'Configurações' && (
            <Configuracoes config={config} onSaveConfig={handleSaveConfig} somenteLeitura={SO_ASSISTENCIA} />
          )}
        </div>
      </main>

      {docGeradoFormOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-surface-card">
              <h2 className="text-lg font-bold">{docGeradoFormData.id ? 'Editar Documento' : 'Novo Documento'}</h2>
              <button onClick={() => setDocGeradoFormOpen(false)} className="text-text-secondary hover:text-text-main">✕</button>
            </div>
            <form onSubmit={async (e) => {
              e.preventDefault()
              try {
                await handleSaveDocumentoGerado(docGeradoFormData)
              } catch (err) {
                alert('Não foi possível salvar o documento: ' + (err instanceof Error ? err.message : (err as { message?: string })?.message || 'erro desconhecido'))
                return
              }
              setDocGeradoFormOpen(false)
            }} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">Tipo</label>
                  <select className="w-full p-2 bg-surface-card border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20" value={docGeradoFormData.tipo} onChange={e => setDocGeradoFormData({ ...docGeradoFormData, tipo: e.target.value })}>
                    <option>Ofício</option><option>Memorando</option><option>Despacho</option><option>Parecer</option><option>Relatório</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">Título *</label>
                  <input required className="w-full p-2 bg-surface-card border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20" value={docGeradoFormData.titulo} onChange={e => setDocGeradoFormData({ ...docGeradoFormData, titulo: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">Conteúdo</label>
                <textarea rows={8} className="w-full p-2 bg-surface-card border border-gray-200 rounded text-sm outline-none focus:ring-2 focus:ring-primary-btn/20 resize-none" value={docGeradoFormData.conteudo} onChange={e => setDocGeradoFormData({ ...docGeradoFormData, conteudo: e.target.value })} />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setDocGeradoFormOpen(false)} className="px-4 py-2 text-text-secondary font-bold hover:text-text-main text-sm">Cancelar</button>
                <button type="submit" className="px-4 py-2 bg-success text-white rounded font-bold hover:opacity-90 text-sm">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
