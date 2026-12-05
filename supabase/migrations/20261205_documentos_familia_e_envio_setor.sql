-- 05/12/2026
-- 1) Documentos da família (RG, CPF, comprovante, cartão do banco...) na ficha da Assistência: arquivos em área PRIVADA.
-- 2) Envio de dados entre setores: Vistoria -> Assistência (protocolo vira ficha) e Assistência -> Vistoria (ficha vira
--    pessoa + protocolo + ocorrência). A cópia nasce no setor de destino, com o número do contador DO DESTINO, e fica
--    editável só por quem é do destino. O vínculo fica em envios_setor (um envio por origem).

-- ---------- Função auxiliar: texto sem acento e em minúsculas ----------
create or replace function public.ascii_min(t text) returns text
language sql immutable set search_path to ''
as $$ select translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') $$;

-- ---------- Próximo número de protocolo de um setor qualquer (só funções internas chamam) ----------
create or replace function public.proximo_numero_setor(p_setor bigint) returns text
language plpgsql security definer set search_path to ''
as $$
declare v_ano int := extract(year from (now() at time zone 'America/Manaus'))::int; v_num int; v_sigla text;
begin
  select s.sigla into v_sigla from public.setores s where s.id = p_setor;
  if not found then raise exception 'Setor não encontrado'; end if;
  if v_sigla is null then
    insert into public.protocolo_contador (ano, ultimo_numero) values (v_ano, 1)
    on conflict (ano) do update set ultimo_numero = public.protocolo_contador.ultimo_numero + 1 returning ultimo_numero into v_num;
    return lpad(v_num::text, 3, '0') || '/' || v_ano::text;
  end if;
  insert into public.contador_protocolo_setor (setor_id, ano, ultimo_numero) values (p_setor, v_ano, 1)
  on conflict (setor_id, ano) do update set ultimo_numero = public.contador_protocolo_setor.ultimo_numero + 1 returning ultimo_numero into v_num;
  return lpad(v_num::text, 3, '0') || '/' || v_ano::text || '-' || v_sigla;
end $$;
revoke all on function public.proximo_numero_setor(bigint) from public, anon, authenticated;

-- ---------- Documentos da família ----------
create table if not exists public.atendimento_documentos (
  id bigserial primary key,
  atendimento_id bigint not null references public.atendimentos(id) on delete cascade,
  tipo text not null default 'outro' check (tipo in ('rg', 'cpf', 'cnh', 'cartao', 'comprovante', 'outro')),
  descricao text,
  caminho text not null,
  largura_mm integer not null default 86 check (largura_mm between 30 and 180),
  incluir_relatorio boolean not null default true,
  ordem integer not null default 0,
  corte_esq smallint not null default 0 check (corte_esq between 0 and 45),
  corte_dir smallint not null default 0 check (corte_dir between 0 and 45),
  corte_topo smallint not null default 0 check (corte_topo between 0 and 45),
  corte_base smallint not null default 0 check (corte_base between 0 and 45),
  criado_em timestamptz not null default now(),
  setor_id bigint not null references public.setores(id),
  criado_por text,
  apagado_em timestamptz,
  apagado_por text
);
create index if not exists atendimento_documentos_atendimento_idx on public.atendimento_documentos (atendimento_id);

create trigger a0_herdar_setor before insert on public.atendimento_documentos for each row execute function public.herdar_setor_atendimento();
create trigger a_carimbar before insert on public.atendimento_documentos for each row execute function public.carimbar();
create trigger b_antes_atualizar before update on public.atendimento_documentos for each row execute function public.antes_atualizar();
create trigger c_apagar_suave before delete on public.atendimento_documentos for each row execute function public.apagar_suave();
create trigger z_auditar after insert or update or delete on public.atendimento_documentos for each row execute function public.auditar();

alter table public.atendimento_documentos enable row level security;
create policy atendimento_documentos_select on public.atendimento_documentos for select to authenticated using (apagado_em is null and public.pode_ler(setor_id, 'atendimentos'));
create policy atendimento_documentos_insert on public.atendimento_documentos for insert to authenticated with check (public.pode_editar(setor_id, 'atendimentos'));
create policy atendimento_documentos_update on public.atendimento_documentos for update to authenticated using (apagado_em is null and public.pode_editar(setor_id, 'atendimentos')) with check (public.pode_editar(setor_id, 'atendimentos'));
create policy atendimento_documentos_delete on public.atendimento_documentos for delete to authenticated using (apagado_em is null and public.pode_editar(setor_id, 'atendimentos'));
grant select, insert, update, delete on public.atendimento_documentos to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- apagar uma ficha esconde também os documentos dela (e o Administrador Geral restaura junto)
create or replace function public.filhos_de() returns table(pai text, filha text, col text)
language sql immutable
as $$ values
  ('pessoas','protocolos','pessoa_id'),
  ('pessoas','documentos_gerados','pessoa_id'),
  ('pessoas','documentos_recebidos','pessoa_id'),
  ('protocolos','encaminhamentos','protocolo_id'),
  ('protocolos','relatorios_vistoria','protocolo_id'),
  ('protocolos','vistoria_fotos','protocolo_id'),
  ('alvaras','alvara_fotos','alvara_id'),
  ('alvaras','alvara_anexos','alvara_id'),
  ('comunidades','comunidade_anexos','comunidade_id'),
  ('atendimentos','atendimento_membros','atendimento_id'),
  ('atendimentos','atendimento_entregas','atendimento_id'),
  ('atendimentos','atendimento_encaminhamentos','atendimento_id'),
  ('atendimentos','atendimento_grupos','atendimento_id'),
  ('atendimentos','atendimento_documentos','atendimento_id') $$;

-- ---------- Arquivos: bucket PRIVADO (o bucket "documentos" antigo é público e não serve para isso) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docs-familias', 'docs-familias', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- o caminho do arquivo é "<id do atendimento>/<nome>.jpg": quem pode ver/editar o arquivo é quem pode ver/editar a ficha
create or replace function public.setor_do_arquivo(p_nome text) returns bigint
language sql stable security definer set search_path to ''
as $$ select a.setor_id from public.atendimentos a
      where a.id = case when split_part(p_nome, '/', 1) ~ '^[0-9]{1,15}$' then split_part(p_nome, '/', 1)::bigint end $$;

create policy docs_familias_select on storage.objects for select to authenticated
  using (bucket_id = 'docs-familias' and public.pode_ler(public.setor_do_arquivo(name), 'atendimentos'));
create policy docs_familias_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'docs-familias' and public.pode_editar(public.setor_do_arquivo(name), 'atendimentos'));
create policy docs_familias_update on storage.objects for update to authenticated
  using (bucket_id = 'docs-familias' and public.pode_editar(public.setor_do_arquivo(name), 'atendimentos'))
  with check (bucket_id = 'docs-familias' and public.pode_editar(public.setor_do_arquivo(name), 'atendimentos'));
create policy docs_familias_delete on storage.objects for delete to authenticated
  using (bucket_id = 'docs-familias' and public.pode_editar(public.setor_do_arquivo(name), 'atendimentos'));

-- ---------- Vínculo dos envios entre setores ----------
create table if not exists public.envios_setor (
  id bigserial primary key,
  origem_tabela text not null check (origem_tabela in ('protocolos', 'atendimentos')),
  origem_id bigint not null,
  origem_numero text,
  destino_tabela text not null check (destino_tabela in ('protocolos', 'atendimentos')),
  destino_id bigint not null,
  destino_numero text,
  de_setor bigint not null references public.setores(id),
  para_setor bigint not null references public.setores(id),
  enviado_por text,
  enviado_em timestamptz not null default now(),
  unique (origem_tabela, origem_id, para_setor)
);
alter table public.envios_setor enable row level security;
create policy envios_setor_select on public.envios_setor for select to authenticated
  using (public.pode_ler(de_setor, 'atendimentos') or public.pode_ler(para_setor, 'atendimentos'));
grant select on public.envios_setor to authenticated;

-- ---------- Vistoria -> Assistência: o protocolo vira uma ficha nova no setor de Assistência ----------
create or replace function public.enviar_para_assistencia(p_protocolo_id bigint) returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  v_p public.protocolos%rowtype; v_pe public.pessoas%rowtype; v_o public.ocorrencias%rowtype;
  v_dest bigint; v_num text; v_id bigint; v_ja text;
  v_hoje date := (now() at time zone 'America/Manaus')::date;
  v_nome text; v_tipos text; v_frase text; v_tip text[] := '{}'; v_outros text; v_evento text;
  v_abrigo text[] := '{}'; v_prop text; v_res text; v_res_outros text; v_imovel text; v_area text; v_obs text;
begin
  select * into v_p from public.protocolos where id = p_protocolo_id and apagado_em is null;
  if not found then raise exception 'Protocolo não encontrado'; end if;
  if not public.pode_editar(v_p.setor_id, 'protocolos') then raise exception 'Sem permissão para enviar este protocolo'; end if;
  select s.id into v_dest from public.setores s where s.sigla = 'AS' limit 1;
  if v_dest is null then raise exception 'Setor de Assistência Social não encontrado'; end if;
  if v_p.setor_id = v_dest then raise exception 'Este protocolo já é da Assistência Social'; end if;
  select e.destino_numero into v_ja from public.envios_setor e
    where e.origem_tabela = 'protocolos' and e.origem_id = v_p.id and e.para_setor = v_dest;
  if found then raise exception 'Este protocolo já foi enviado para a Assistência (ficha %).', v_ja; end if;

  select * into v_pe from public.pessoas where id = v_p.pessoa_id and apagado_em is null;
  select * into v_o from public.ocorrencias where protocolo = v_p.numero and apagado_em is null order by created_at desc limit 1;

  v_nome := coalesce(nullif(trim(v_pe.nome), ''), nullif(trim(v_o.solicitante_nome), ''));
  if v_nome is null then raise exception 'O protocolo não tem pessoa cadastrada. Cadastre a pessoa antes de enviar.'; end if;

  -- tipo do evento: do jeito do aplicativo -> frase e tipificação da ficha social
  v_frase := case v_o.tipificacao
    when 'Edificação (dano estrutural)' then 'danos estruturais em edificação'
    when 'Muro' then 'danos em muro'
    when 'Barranco / erosão / terras caídas' then 'erosão e desbarrancamento (terras caídas)'
    when 'Incêndio' then 'incêndio'
    when 'Chuvas intensas / alagamento' then 'alagamento decorrente de chuvas intensas'
    when 'Vendaval / destelhamento' then 'destelhamento decorrente de vendaval'
    when 'Cheia / enchente' then 'cheia'
    when 'Ponte / passarela' then 'comprometimento de ponte/passarela'
    when 'Árvore' then 'árvore com risco de queda'
    when 'Rede elétrica / poste' then 'risco envolvendo a rede elétrica'
    else coalesce(nullif(trim(v_o.tipificacao_outro), ''), nullif(trim(v_o.tipificacao), ''), nullif(trim(v_p.assunto), '')) end;
  v_tipos := public.ascii_min(coalesce(v_o.tipificacao, '') || ' ' || coalesce(v_o.tipificacao_outro, '') || ' ' || coalesce(v_p.assunto, ''));
  if v_tipos ~ 'alag|inunda|cheia|enchente' then v_tip := v_tip || 'alagamento'::text; end if;
  if v_tipos ~ 'desliz|barranco|eros|terras cai' then v_tip := v_tip || 'deslizamento'::text; end if;
  if v_tipos ~ 'incend' then v_tip := v_tip || 'incendio'::text; end if;
  if v_tipos ~ 'vendaval|destelh|temporal|tempest' then v_tip := v_tip || 'tempestade'::text; end if;
  if cardinality(v_tip) = 0 then v_tip := array['outros']; v_outros := v_frase; end if;
  v_evento := coalesce(initcap(left(v_frase, 1)) || substr(v_frase, 2), '');

  if coalesce(v_o.desabrigados, 0) > 0 then v_abrigo := v_abrigo || 'desabrigados'::text; end if;
  if coalesce(v_o.desalojados, 0) > 0 then v_abrigo := v_abrigo || 'desalojados'::text; end if;

  v_prop := case when public.ascii_min(v_o.propriedade) like 'propri%' then 'propria'
                 when public.ascii_min(v_o.propriedade) like 'ced%' then 'cedida'
                 when public.ascii_min(v_o.propriedade) like 'alug%' then 'alugada' end;
  v_res := case when public.ascii_min(v_o.material_construcao) ~ 'alvenaria' then 'alvenaria'
                when public.ascii_min(v_o.material_construcao) ~ 'misto|mista' then 'misto'
                when public.ascii_min(v_o.material_construcao) ~ 'madeira' then 'madeira'
                when public.ascii_min(v_o.material_construcao) ~ 'barro|taipa' then 'barro'
                when nullif(trim(v_o.material_construcao), '') is not null then 'outros' end;
  v_res_outros := case when v_res = 'outros' then trim(v_o.material_construcao) end;
  v_imovel := case when public.ascii_min(v_o.tipo_imovel) ~ 'residen|casa' then 'residencial'
                   when public.ascii_min(v_o.tipo_imovel) ~ 'comerc' then 'comercial' end;
  v_area := case when public.ascii_min(v_o.localizacao) ~ 'urbana' then 'urbana'
                 when public.ascii_min(v_o.localizacao) ~ 'rural' then 'rural' end;

  -- observações: o que a Vistoria constatou (o vínculo com o protocolo de origem fica em envios_setor)
  v_obs := nullif(concat_ws(E'\n', nullif(trim(v_o.descricao_situacao), ''),
             case when nullif(trim(v_o.relatado), '') is not null then 'Relatado no local: ' || trim(v_o.relatado) end), '');

  v_num := public.proximo_numero_setor(v_dest);
  insert into public.atendimentos (
    protocolo, evento, tipificacao, tipificacao_outros, situacao, data_cadastro,
    resp_nome, resp_cpf, resp_rg, resp_telefone, resp_nascimento, resp_genero, resp_estado_civil,
    endereco, ponto_referencia, bairro_comunidade, area_afetada, tipo_imovel, tipo_residencia, tipo_residencia_outros, propriedade,
    abrigo, pessoas_afetadas, familias_afetadas, observacoes, renda_familiar, setor_id)
  values (
    v_num, v_evento, v_tip, v_outros, 'em_atendimento', v_hoje,
    v_nome, nullif(trim(v_pe.cpf), ''), nullif(trim(v_pe.rg), ''), nullif(trim(v_pe.telefone), ''),
    case when v_pe.data_nascimento ~ '^\d{4}-\d{2}-\d{2}$' then v_pe.data_nascimento::date end,
    nullif(trim(v_pe.genero), ''), nullif(trim(v_pe.estado_civil), ''),
    coalesce(nullif(trim(v_o.endereco), ''), nullif(trim(v_pe.endereco), '')),
    coalesce(nullif(trim(v_o.ponto_referencia), ''), nullif(trim(v_pe.ponto_referencia), '')),
    coalesce(nullif(trim(v_o.bairro), ''), nullif(trim(v_pe.bairro), '')),
    v_area, v_imovel, v_res, v_res_outros, v_prop,
    v_abrigo, nullif(v_o.pessoas_afetadas, 0), nullif(v_o.familias_afetadas, 0), v_obs,
    case when v_pe.renda_familiar ~ '^[0-9]+([.,][0-9]{1,2})?$' then replace(v_pe.renda_familiar, ',', '.')::numeric end,
    v_dest)
  returning id into v_id;

  insert into public.envios_setor (origem_tabela, origem_id, origem_numero, destino_tabela, destino_id, destino_numero, de_setor, para_setor, enviado_por)
  values ('protocolos', v_p.id, v_p.numero, 'atendimentos', v_id, v_num, v_p.setor_id, v_dest, coalesce(nullif(public.meu_email(), ''), '(sistema)'));
  return jsonb_build_object('id', v_id, 'numero', v_num);
end $$;

-- ---------- Assistência -> Vistoria: a ficha vira pessoa + protocolo + ocorrência no setor de Vistoria ----------
create or replace function public.enviar_para_vistoria(p_atendimento_id bigint) returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  v_a public.atendimentos%rowtype; v_dest bigint; v_num text; v_ja text; v_pessoa bigint; v_prot bigint;
  v_hoje date := (now() at time zone 'America/Manaus')::date;
  v_tipo text; v_outro text; v_assunto text; v_desc text; v_cpf text; v_danos text;
begin
  select * into v_a from public.atendimentos where id = p_atendimento_id and apagado_em is null;
  if not found then raise exception 'Ficha não encontrada'; end if;
  if not public.pode_editar(v_a.setor_id, 'atendimentos') then raise exception 'Sem permissão para enviar esta ficha'; end if;
  v_dest := public.setor_vistoria();
  if v_dest is null then raise exception 'Setor de Vistoria não encontrado'; end if;
  if v_a.setor_id = v_dest then raise exception 'Esta ficha já é do setor de Vistoria'; end if;
  select e.destino_numero into v_ja from public.envios_setor e
    where e.origem_tabela = 'atendimentos' and e.origem_id = v_a.id and e.para_setor = v_dest;
  if found then raise exception 'Esta ficha já foi enviada para a Vistoria (protocolo %).', v_ja; end if;

  -- a pessoa: se o CPF já existe no cadastro da Vistoria, reaproveita; senão cria
  v_cpf := regexp_replace(coalesce(v_a.resp_cpf, ''), '\D', '', 'g');
  if length(v_cpf) > 0 then
    select p.id into v_pessoa from public.pessoas p
      where p.setor_id = v_dest and p.apagado_em is null and regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = v_cpf limit 1;
  end if;
  if v_pessoa is null then
    insert into public.pessoas (nome, cpf, telefone, endereco, bairro, ponto_referencia, rg, data_nascimento, genero, estado_civil,
                                num_pessoas_familia, renda_familiar, observacoes, setor_id)
    values (trim(v_a.resp_nome), coalesce(v_a.resp_cpf, ''), coalesce(v_a.resp_telefone, ''), coalesce(v_a.endereco, ''),
            v_a.bairro_comunidade, v_a.ponto_referencia, v_a.resp_rg, v_a.resp_nascimento::text, v_a.resp_genero, v_a.resp_estado_civil,
            v_a.pessoas_afetadas, v_a.renda_familiar::text,
            'Cadastrada a partir da ficha ' || coalesce(v_a.protocolo, '#' || v_a.id) || ' da Assistência Social.', v_dest)
    returning id into v_pessoa;
  end if;

  -- tipo da ocorrência no padrão do aplicativo
  v_tipo := case v_a.tipificacao[1]
    when 'alagamento' then 'Chuvas intensas / alagamento'
    when 'deslizamento' then 'Barranco / erosão / terras caídas'
    when 'incendio' then 'Incêndio'
    when 'tempestade' then 'Vendaval / destelhamento'
    else 'Outros' end;
  v_outro := case when v_tipo = 'Outros' then coalesce(nullif(trim(v_a.tipificacao_outros), ''), nullif(trim(v_a.evento), '')) end;
  v_assunto := coalesce(nullif(trim(v_a.evento), ''), nullif(v_tipo, 'Outros'), 'Ocorrência atendida pela Assistência Social');

  v_num := public.proximo_numero_setor(v_dest);
  insert into public.protocolos (pessoa_id, numero, assunto, descricao, data_entrada, status, setor_id)
  values (v_pessoa, v_num, v_assunto, 'Dados recebidos da Assistência Social (ficha ' || coalesce(v_a.protocolo, '#' || v_a.id) || ').', v_hoje, 'aberto', v_dest)
  returning id into v_prot;

  v_danos := nullif(concat_ws(E'\n',
    case when cardinality(v_a.danos) > 0 then 'Danos constatados pela Assistência Social: ' || array_to_string(v_a.danos, ', ') || '.' end,
    case when nullif(trim(v_a.danos_materiais), '') is not null then 'Perdas materiais: ' || replace(trim(v_a.danos_materiais), E'\n', '; ') end), '');
  v_desc := nullif(concat_ws(E'\n', nullif(trim(v_a.observacoes), ''), v_danos), '');

  insert into public.ocorrencias (pessoa_id, protocolo, origem, solicitante_nome, endereco, bairro, ponto_referencia, data_vistoria,
                                  tipificacao, tipificacao_outro, pessoas_afetadas, familias_afetadas, desabrigados, desalojados,
                                  descricao_situacao, tipo_imovel, material_construcao, propriedade, setor_id)
  values (v_pessoa, v_num, 'assistencia_social', trim(v_a.resp_nome), v_a.endereco, v_a.bairro_comunidade, v_a.ponto_referencia, v_a.data_visita,
          v_tipo, v_outro, v_a.pessoas_afetadas, v_a.familias_afetadas,
          case when 'desabrigados' = any(v_a.abrigo) then v_a.pessoas_afetadas end,
          case when 'desalojados' = any(v_a.abrigo) then v_a.pessoas_afetadas end,
          v_desc,
          case v_a.tipo_imovel when 'residencial' then 'Residencial' when 'comercial' then 'Comercial' end,
          case when v_a.tipo_residencia = 'outros' then v_a.tipo_residencia_outros else initcap(v_a.tipo_residencia) end,
          case v_a.propriedade when 'propria' then 'Própria' when 'cedida' then 'Cedida' when 'alugada' then 'Alugada' end,
          v_dest);

  insert into public.envios_setor (origem_tabela, origem_id, origem_numero, destino_tabela, destino_id, destino_numero, de_setor, para_setor, enviado_por)
  values ('atendimentos', v_a.id, v_a.protocolo, 'protocolos', v_prot, v_num, v_a.setor_id, v_dest, coalesce(nullif(public.meu_email(), ''), '(sistema)'));
  return jsonb_build_object('id', v_prot, 'numero', v_num);
end $$;

revoke all on function public.enviar_para_assistencia(bigint), public.enviar_para_vistoria(bigint) from public, anon;
grant execute on function public.enviar_para_assistencia(bigint), public.enviar_para_vistoria(bigint) to authenticated;
