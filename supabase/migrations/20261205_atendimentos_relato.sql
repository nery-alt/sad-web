-- 05/12/2026: relato do responsável familiar (como o fato ocorreu, segundo a família): alimenta a seção "Descrição da Situação" do Relatório Social
alter table public.atendimentos add column if not exists relato text;
