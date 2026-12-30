import { supabase } from './supabase'
import { buscarFornecedorVencedorItem, type DadosPregaoPncp } from './comprasGovApi'
import { preparar, type Vencedor } from './sincronizacaoAtas'
import type { ApiResult } from './api'
import type { ItemPregao } from '../types'

export interface UpsertPregaoResult {
  pregaoId: string
  itensNovos: number
  itensAtualizados: number
  resumo: string
  pendencias: number
}

export async function upsertPregaoPncp(
  dados: DadosPregaoPncp, cancelado = () => false
): Promise<ApiResult<UpsertPregaoResult>> {
  const {data: atual, error} = await supabase.from('pregoes')
    .select('id,updated_at,itens:itens_pregao(*)')
    .eq('id_pncp_compra', dados.compra).maybeSingle()
  if (error) return {data:null,error:error.message}
  const anteriores: ItemPregao[] = atual?.itens ?? []
  if (atual && !anteriores.length) throw new Error('Pregão sem itens para confronto. Verifique o cadastro.')
  const vencedores = new Map<number,Vencedor>()
  const verificar = dados.catalogo.filter(c => /^(Homologado|Adjudicado)$/i.test(c.situacaoCompraItemNome ?? '') &&
    !anteriores.some(i => i.numero_item===Number(c.numeroItem) && i.fornecedor_cnpj))
  for (let i=0; i<verificar.length; i+=5) {
    if (cancelado()) throw new Error('Operação cancelada.')
    await Promise.all(verificar.slice(i,i+5).map(async c => {
      const n = Number(c.numeroItem)
      const v = await buscarFornecedorVencedorItem(dados.compra,n)
      if (v) vencedores.set(n,v)
    }))
  }
  const plano = preparar(dados,anteriores,vencedores,!atual)
  if (cancelado()) throw new Error('Operação cancelada.')
  if (!plano.linhas.length) throw new Error('Sem alterações seguras. '+plano.resumo)
  const {data:id,error:erro} = await supabase.rpc('sincronizar_atas_pregao',{
    cab: dados.pregao, linhas: plano.linhas, versao: atual?.updated_at ?? null,
    quantidade_anterior: anteriores.length
  })
  if (erro || !id) return {data:null,error:erro?.message ?? 'Gravação não confirmada.'}
  return {data:{pregaoId:id, itensNovos:atual?0:plano.linhas.length, itensAtualizados:atual?plano.linhas.length:0,
    resumo:plano.resumo,pendencias:plano.avisos.length},error:null}
}
