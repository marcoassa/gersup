-- Classificação derivada, sem substituir o histórico nem a situação detalhada.
begin;
set local lock_timeout='3s';
alter table public.demandas add column if not exists situacao_acompanhamento text generated always as (case
 when estado_demanda = 'ATENDIDA' then 'Encerrada'
 when entrega = 'ENTREGUE' and estado_demanda in ('ABERTA','EMPENHADO_AGUARDANDO_ENTREGA') and etapa_compra='EMPENHADO' then 'Entregue, aguardando distribuição'
 when estado_demanda='EMPENHADO_AGUARDANDO_ENTREGA' and entrega<>'ENTREGUE' then 'Empenhado, aguardando entrega'
 when pregao_vigencia='SIM' and (estado_demanda='AGUARDANDO_RECURSO' or (estado_demanda='PARCIALMENTE_ATENDIDA' and etapa_compra='RECURSO')) then 'Com ata vigente, aguardando recursos'
 when pregao_vigencia='NAO' and estado_demanda='AGUARDANDO_PREGAO' and etapa_compra='PREGAO' then 'Sem ata vigente, aguardando homologação de ata'
 when pregao_vigencia='NAO' and estado_demanda='AGUARDANDO_PREGAO' and etapa_compra='SEM_VIA' then 'Sem ata vigente, necessita processo de aquisição'
 else null end) stored;
comment on column public.demandas.situacao_acompanhamento is 'Classificação de acompanhamento da demanda por estado e etapa. Nulo indica enquadramento pendente. Confirmar o prazo da ata nas referências vigentes antes de empenhar. PREGAO pressupõe homologação pendente confirmada, SEM_VIA indica necessidade de processo.';
notify pgrst, 'reload schema';
commit;
