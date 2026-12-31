begin;
-- PostgreSQL 17+. Aplicar após demandas_acompanhamento.sql.
-- A ocorrência é explícita e exige evidência. O histórico e a confirmação de entrega permanecem independentes.
set local lock_timeout='3s';
alter table public.demandas
  drop constraint demandas_estado_demanda_check,
  add constraint demandas_estado_demanda_check check (estado_demanda in (
    'ABERTA','AGUARDANDO_PREGAO','AGUARDANDO_RECURSO','EMPENHADO_AGUARDANDO_ENTREGA',
    'PARCIALMENTE_ATENDIDA','ATENDIDA','DISCREPANCIA_RECEBIMENTO'
  )),
  add constraint demandas_discrepancia_evidencia check (
    estado_demanda <> 'DISCREPANCIA_RECEBIMENTO' or evidencia_entrega ~ '[^[:space:]]'
  );
alter table public.demandas alter column situacao_acompanhamento set expression as (case
 when estado_demanda = 'ATENDIDA' then 'Encerrada'
 when estado_demanda='DISCREPANCIA_RECEBIMENTO' then 'Discrepância no recebimento, aguardando solução'
 when entrega = 'ENTREGUE' and estado_demanda in ('ABERTA','EMPENHADO_AGUARDANDO_ENTREGA') and etapa_compra='EMPENHADO' then 'Entregue, aguardando distribuição'
 when estado_demanda='EMPENHADO_AGUARDANDO_ENTREGA' and entrega<>'ENTREGUE' then 'Empenhado, aguardando entrega'
 when pregao_vigencia='SIM' and (estado_demanda='AGUARDANDO_RECURSO' or (estado_demanda='PARCIALMENTE_ATENDIDA' and etapa_compra='RECURSO')) then 'Com ata vigente, aguardando recursos'
 when pregao_vigencia='NAO' and estado_demanda='AGUARDANDO_PREGAO' and etapa_compra='PREGAO' then 'Sem ata vigente, aguardando homologação de ata'
 when pregao_vigencia='NAO' and estado_demanda='AGUARDANDO_PREGAO' and etapa_compra='SEM_VIA' then 'Sem ata vigente, necessita processo de aquisição'
 else null end);
notify pgrst, 'reload schema';
commit;
