-- Atualização atômica por compra. Preserva as políticas RLS das tabelas existentes.
alter table public.itens_pregao
  add column if not exists valor_original numeric,
  add column if not exists data_reajuste date,
  add column if not exists historico_ata jsonb not null default '[]'::jsonb;

create or replace function public.sincronizar_atas_pregao(
  cab jsonb, linhas jsonb, versao timestamptz, quantidade_anterior integer
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  compra text := cab->>'id_pncp_compra';
  p public.pregoes%rowtype;
  i public.itens_pregao%rowtype;
  x record;
  novo boolean;
  inicio date;
  fim date;
  agora timestamptz := statement_timestamp();
  valores boolean := false;
  anterior jsonb;
begin
  if compra is null or compra !~ '^[0-9]{14}-[0-9]+-[0-9]+/[0-9]{4}$'
    or coalesce(jsonb_array_length(linhas),0)=0
    or (select count(distinct (l->>'numero_item')::int) from jsonb_array_elements(linhas) l) <> jsonb_array_length(linhas)
  then raise exception 'Identificador ou lista de itens inválida'; end if;

  select * into p from public.pregoes where id_pncp_compra=compra for update;
  novo := not found;
  if novo then
    if versao is not null or quantidade_anterior is distinct from 0 then raise exception 'Cadastro alterado. Consulte novamente'; end if;
    select max((l->>'data_vigencia_final')::date) into fim from jsonb_array_elements(linhas) l;
    fim := greatest(fim,(cab->>'data_vigencia_final')::date);
    if fim is null then raise exception 'Nenhuma vigência confirmada'; end if;
    insert into public.pregoes(id_pncp_compra,numero_pregao,objeto,uasg_gerenciadora,numero_compra,ano_compra,status_ata,data_vencimento)
    values(compra,cab->>'numero_pregao',cab->>'objeto',cab->>'uasg_gerenciadora',cab->>'numero_compra',
      (cab->>'ano_compra')::integer,'Ata de Registro de Preços',fim) returning * into p;
  else
    if versao is null or p.updated_at is distinct from versao then raise exception 'Pregão alterado. Consulte novamente'; end if;
    perform 1 from public.itens_pregao where pregao_id=p.id order by numero_item for update;
    if quantidade_anterior is distinct from (select count(*)::int from public.itens_pregao where pregao_id=p.id)
    then raise exception 'Lista de itens alterada. Consulte novamente'; end if;
  end if;

  for x in select * from jsonb_to_recordset(linhas) as r(
    id uuid, versao timestamptz, numero_item int, numero_ata text, id_pncp_ata text, data_vigencia_inicial date,
    data_vigencia_final date, fornecedor_cnpj text, fornecedor_nome text, descricao text, unidade text,
    quantidade_licitada numeric, quantidade_empenhada numeric, saldo_empenho numeric, valor_unitario numeric,
    status_pncp text, data_reajuste date
  ) loop
    if x.numero_item <= 0 then raise exception 'Número de item inválido'; end if;
    if not novo or x.id_pncp_ata is not null then
      if x.id_pncp_ata is null or x.id_pncp_ata !~ ('^'||compra||'-[0-9]+$')
        or coalesce(x.numero_ata,'') !~ '^[0-9]+/[0-9]{4}$'
        or length(regexp_replace(coalesce(x.fornecedor_cnpj,''),'[^0-9]','','g'))<>14
        or x.data_vigencia_inicial is null or x.data_vigencia_final is null or x.data_vigencia_inicial>x.data_vigencia_final
        or x.status_pncp is null or x.status_pncp not in ('Homologado','Adjudicado')
      then raise exception 'Vínculo inválido no item %',x.numero_item; end if;
    end if;
    if novo then
      if x.quantidade_licitada<0 or x.quantidade_empenhada<0 or x.saldo_empenho<0
        or x.saldo_empenho+x.quantidade_empenhada>x.quantidade_licitada
        or (x.id_pncp_ata is not null and coalesce(x.valor_unitario,0)<=0)
        or (x.id_pncp_ata is null and (x.saldo_empenho is distinct from 0 or x.data_vigencia_final is not null
              or x.numero_ata is not null or x.data_vigencia_inicial is not null or x.valor_unitario<0))
      then raise exception 'Valor ou saldo inválido no item %',x.numero_item; end if;
      insert into public.itens_pregao(pregao_id,id_pncp_compra,numero_item,numero_ata,id_pncp_ata,uasg_gerenciadora,
        data_vigencia_inicial,data_vigencia_final,fornecedor_cnpj,fornecedor_nome,descricao,unidade,quantidade_licitada,
        quantidade_empenhada,saldo_empenho,saldo_restante,valor_unitario,valor_original,status_pncp,data_ultima_atualizacao_api)
      values(p.id,compra,x.numero_item,x.numero_ata,x.id_pncp_ata,p.uasg_gerenciadora,x.data_vigencia_inicial,x.data_vigencia_final,
        x.fornecedor_cnpj,x.fornecedor_nome,x.descricao,x.unidade,x.quantidade_licitada,x.quantidade_empenhada,x.saldo_empenho,
        x.saldo_empenho,x.valor_unitario,x.valor_unitario,x.status_pncp,agora);
    else
      select * into strict i from public.itens_pregao where id=x.id and pregao_id=p.id and numero_item=x.numero_item;
      if i.updated_at is distinct from x.versao or (nullif(i.fornecedor_cnpj,'') is not null and i.fornecedor_cnpj<>x.fornecedor_cnpj)
        or (i.id_pncp_ata=x.id_pncp_ata and (i.data_vigencia_final>x.data_vigencia_final or i.data_vigencia_inicial<>x.data_vigencia_inicial))
      then raise exception 'Conflito de cadastro no item %',x.numero_item; end if;
      if x.valor_unitario is not null then
        if x.valor_unitario<=0 or x.data_reajuste is null or x.data_reajuste>current_date or x.data_reajuste<=i.data_reajuste
        then raise exception 'Reajuste inválido'; end if;
        valores := true;
      elsif x.data_reajuste is not null then raise exception 'Reajuste sem valor'; end if;
      if x.quantidade_empenhada is not null or x.saldo_empenho is not null then
        if x.quantidade_empenhada is null or x.saldo_empenho is null or x.quantidade_empenhada<i.quantidade_empenhada
          or x.quantidade_empenhada>i.quantidade_licitada or x.saldo_empenho<0 or x.saldo_empenho>i.saldo_empenho
          or x.saldo_empenho+x.quantidade_empenhada is distinct from i.saldo_empenho+i.quantidade_empenhada
        then raise exception 'Saldo divergente no item %',x.numero_item; end if;
        valores := true;
      end if;
      anterior := '[]'::jsonb;
      if (i.id_pncp_ata,i.numero_ata,i.data_vigencia_inicial,i.data_vigencia_final)
          is distinct from (x.id_pncp_ata,x.numero_ata,x.data_vigencia_inicial,x.data_vigencia_final)
          or x.valor_unitario is not null or x.saldo_empenho is not null then
        anterior := jsonb_build_array(jsonb_build_object('em',agora,'ata',i.numero_ata,'ate',i.data_vigencia_final,
          'valor',i.valor_unitario,'saldo',i.saldo_empenho,'novaAta',x.numero_ata,'novoFim',x.data_vigencia_final,
          'novoValor',coalesce(x.valor_unitario,i.valor_unitario),'novoSaldo',coalesce(x.saldo_empenho,i.saldo_empenho)));
      end if;
      update public.itens_pregao set
        numero_ata=x.numero_ata,id_pncp_ata=x.id_pncp_ata,data_vigencia_inicial=x.data_vigencia_inicial,data_vigencia_final=x.data_vigencia_final,
        fornecedor_cnpj=x.fornecedor_cnpj,fornecedor_nome=coalesce(x.fornecedor_nome,i.fornecedor_nome),
        status_pncp=x.status_pncp,valor_original=coalesce(i.valor_original,i.valor_unitario),
        valor_unitario=coalesce(x.valor_unitario,i.valor_unitario),data_reajuste=coalesce(x.data_reajuste,i.data_reajuste),
        quantidade_empenhada=coalesce(x.quantidade_empenhada,i.quantidade_empenhada),
        saldo_empenho=coalesce(x.saldo_empenho,i.saldo_empenho),saldo_restante=coalesce(x.saldo_empenho,i.saldo_restante),
        historico_ata=i.historico_ata||anterior,data_ultima_atualizacao_api=agora,updated_at=agora
      where id=i.id;
      if not found then raise exception 'Item sem autorização para atualização'; end if;
    end if;
  end loop;
  select min(data_vigencia_inicial),max(data_vigencia_final) into inicio,fim
    from public.itens_pregao where pregao_id=p.id and nullif(id_pncp_ata,'') is not null;
  if novo then fim := greatest(fim,p.data_vencimento); end if;
  if fim is null then raise exception 'Sem validade confirmada'; end if;
  if novo or valores then
    select round(sum(quantidade_licitada*valor_unitario),2),round(sum(quantidade_empenhada*valor_unitario),2)
      into p.valor_total,p.valor_empenhado from public.itens_pregao where pregao_id=p.id and status_pncp in ('Homologado','Adjudicado');
  end if;
  update public.pregoes set data_vigencia_inicial=inicio,data_vigencia_final=fim,data_vencimento=fim,
    valor_total=p.valor_total,valor_empenhado=p.valor_empenhado,data_ultima_atualizacao_api=agora,updated_at=agora,
    numero_ata=case when (select count(distinct nullif(numero_ata,'')) from public.itens_pregao where pregao_id=p.id)=1
      then (select max(numero_ata) from public.itens_pregao where pregao_id=p.id) end,
    id_pncp_ata=case when (select count(distinct nullif(id_pncp_ata,'')) from public.itens_pregao where pregao_id=p.id)=1
      then (select max(id_pncp_ata) from public.itens_pregao where pregao_id=p.id) end
  where id=p.id;
  if not found then raise exception 'Pregão sem autorização para atualização'; end if;
  return p.id;
end $$;
revoke execute on function public.sincronizar_atas_pregao(jsonb,jsonb,timestamptz,integer) from public,anon;
grant execute on function public.sincronizar_atas_pregao(jsonb,jsonb,timestamptz,integer) to authenticated;
