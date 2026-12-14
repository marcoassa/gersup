-- Saldos são consultados ao abrir a tela. Nenhuma movimentação ou baixa automática.
alter table public.demandas add column estoque_master text;
create table public.demandas_estoque_csv (
 demanda_id uuid primary key references public.demandas(id) on delete cascade,
 data_referencia date not null,
 pn text not null, mpn text not null, cm text not null, descricao text not null,
 itens jsonb not null check(jsonb_typeof(itens)='array')
);
alter table public.demandas_estoque_csv enable row level security;
revoke all on public.demandas_estoque_csv from anon, public, authenticated;
grant select,insert,update on public.demandas_estoque_csv to authenticated;
create policy estoque_csv_proprio on public.demandas_estoque_csv for all to authenticated
 using (exists(select from public.demandas d where d.id=demanda_id and d.owner_id=(select auth.uid())))
 with check (exists(select from public.demandas d where d.id=demanda_id and d.owner_id=(select auth.uid())));

-- A importação do mercado interno consolida por Master. Não somar o CSV ao mesmo saldo.
create view public.demandas_saldos with (security_invoker=true) as
with
carga as (select max(data_referencia) as dia from public.estoque where ambiente='CAVEX'),
base as materialized (
 select id, codigo, estoque_master, dados_origem as origem, pregoes_vigentes, cm, pn, mpn, descricao,
   coalesce(nullif(dados_origem->>'pn',''), '') = pn
   and coalesce(dados_origem->>'mpn','') = mpn
   and coalesce(dados_origem->>'cm','') = cm
   and coalesce(dados_origem->>'descricao','') = descricao as original
 from public.demandas
),
refs as (
 select id, regexp_replace(upper(k),'[^A-Z0-9]','','g') as chave
 from base cross join lateral (values (pn),(mpn),(descricao)) r(k) where k<>''
),
catalogo as materialized (
 select cd_comp_master as master, cd_comp, pn, mpn, nomenclatura, cm
 from public.produtos where ativo and cd_comp_master <> ''
),
indices as (
 select master, regexp_replace(upper(k),'[^A-Z0-9]','','g') as chave
 from catalogo cross join lateral (values (pn),(mpn)) r(k) where k<>''
),
ligacoes as (
 select b.id, p.master, 0 as nivel, 'Componente informado' as motivo from base b join catalogo p on p.cd_comp=b.estoque_master
 union all
 select id, origem->>'master', 1, 'Master da demanda' from base where original and origem->>'master' <> ''
 union all
 select r.id, p.master, 2, 'PN ou MPN' from refs r join indices p using(chave)
 where length(r.chave)>=5 and r.chave ~ '[0-9]'
 union all
 select b.id,p.master,3,'CM' from base b join catalogo p on p.cm=b.cm where b.cm<>''
 union all
 select b.id,t.cd_comp_master,5,'Item de pregão' from base b
 cross join lateral jsonb_array_elements(b.pregoes_vigentes) v
 join public.itens_pregao t on t.id::text=v->>'item_id' and t.numero_item::text=v->>'item'
 where t.cd_comp_master is not null and (b.original or b.origem='{}') and jsonb_array_length(b.pregoes_vigentes)=1
 union all
 select b.id,p.master,6,'Candidato da origem' from base b cross join lateral jsonb_array_elements(b.origem->'cadastro_candidatos') c
 join catalogo p on p.cd_comp=c->>'cd_comp'
 where b.original
),
validas as (
 select distinct l.*,min(nivel) over(partition by l.id) as melhor
 from ligacoes l join (select id as did,estoque_master as manual from base) z on z.did=l.id and (z.manual is null or l.nivel=0) where exists(select 1 from catalogo p where p.master=l.master)
),
familias as (
 select v.id,v.master,v.motivo,v.nivel,p.nomenclatura,p.mpn,e.estoque_lib,e.estoque_res, e.estoque_total
 from validas v cross join carga
 left join catalogo p on p.cd_comp=v.master
 left join public.estoque e on e.cd_comp=v.master and e.ambiente='CAVEX' and e.data_referencia=carga.dia
 where v.nivel=v.melhor
), agrupado as (
select b.id as demanda_id,b.codigo,b.estoque_master, carga.dia as data_referencia,
  case when carga.dia is null or count(f.master)<>1 or min(f.nivel)>=5 then 'CONFERIR'
       when coalesce(max(f.estoque_lib),0)>0 then 'COM' else 'SEM' end as situacao,
  coalesce(jsonb_agg(to_jsonb(f)-'id'-'nivel' order by f.master) filter(where f.master is not null),'[]'::jsonb) as familias
from base b cross join carga left join familias f on f.id=b.id
group by b.id,b.codigo,b.estoque_master,carga.dia
)
select a.demanda_id,a.codigo,a.data_referencia,
 case when a.data_referencia is null then 'CONFERIR'
      when a.estoque_master is not null then a.situacao
      when s.itens->0->>'motivo'='Descrição semelhante' then 'CONFERIR'
      when jsonb_array_length(s.itens)>0 then
       case when exists(select 1 from jsonb_array_elements(s.itens) i where (i->>'estoque_lib')::numeric>0) then 'COM' else 'SEM' end
      when a.familias='[]' and s.demanda_id is not null and
        (length(regexp_replace(d.pn||d.mpn,'[^0-9a-zA-Z]','','g'))>=5 and (d.pn||d.mpn) ~ '[0-9]') then 'SEM'
      else a.situacao end as situacao,
 case when a.estoque_master is null and jsonb_array_length(s.itens)>0 then s.itens else a.familias end as familias
from agrupado a join base d on d.id=a.demanda_id
left join public.demandas_estoque_csv s on s.demanda_id=a.demanda_id
 and s.data_referencia=a.data_referencia and s.pn=d.pn and s.mpn=d.mpn and s.cm=d.cm and s.descricao=d.descricao;
revoke all on public.demandas_saldos from anon,public,authenticated;
grant select on public.demandas_saldos to authenticated;
