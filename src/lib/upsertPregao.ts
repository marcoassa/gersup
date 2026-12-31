import { supabase } from './supabase'
import { buscarFornecedorVencedorItem, type DadosPregaoPncp } from './comprasGovApi'
import { limpar, preparar, quantidadesDivergem, type Vencedor } from './sincronizacaoAtas'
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
  const consultar = new Set<number>()
  const porItem = new Map(anteriores.map(i=>[i.numero_item,i]))
  for (const {ata,itens} of dados.lotes) {
    for (const linha of itens) {
      const n = Number(linha.numeroItem)
      const i = porItem.get(n)
      if (!i || linha.itemExcluido || linha.cancelado) continue
      // Consultar o resultado antes de usar quantidades divergentes numa baixa ou troca de vínculo.
      const precisaQuantidade = quantidadesDivergem(linha) && (i.bloqueio_ata ||
        i.id_pncp_ata!==ata.numeroControlePncpAta || Number(linha.quantidadeEmpenhada)>Number(i.quantidade_empenhada))
      if (precisaQuantidade || limpar(linha.niFornecedor)!==limpar(i.fornecedor_cnpj) ||
          (i.id_pncp_ata && i.id_pncp_ata!==ata.numeroControlePncpAta &&
           !dados.lotes.some(l=>l.ata.numeroControlePncpAta===i.id_pncp_ata)) ||
          Number(linha.valorUnitario)!==Number(i.valor_unitario) ||
          !/^(Homologado|Adjudicado)$/i.test(i.status_pncp ?? '')) consultar.add(n)
    }
  }
  const verificar = dados.catalogo.filter(c => /^(Homologado|Adjudicado)$/i.test(c.situacaoCompraItemNome ?? '') &&
    (!porItem.get(Number(c.numeroItem))?.fornecedor_cnpj || consultar.has(Number(c.numeroItem))))
  const falhas:string[]=[]
  for (let i=0; i<verificar.length; i+=5) {
    if (cancelado()) throw new Error('Operação cancelada.')
    await Promise.all(verificar.slice(i,i+5).map(async c => {
      const n = Number(c.numeroItem)
      try {
        const v = await buscarFornecedorVencedorItem(dados.compra,n)
        if (v) vencedores.set(n,v)
      } catch {
        falhas.push('Item '+n+' • consulta de resultado do PNCP indisponível.')
      }
    }))
  }
  const plano = preparar(dados,anteriores,vencedores,!atual)
  if (cancelado()) throw new Error('Operação cancelada.')
  if (!plano.linhas.length && !plano.bloqueios.length) throw new Error('Sem alterações seguras. '+plano.resumo)
  plano.avisos.push(...falhas)
  const cab = {...dados.pregao, atas:plano.atas, bloqueios:plano.bloqueios,
    avisos:plano.avisos, mudancas:plano.mudancas}
  const {data:id,error:erro} = await supabase.rpc('sincronizar_atas_pregao',{
    cab, linhas: plano.linhas, versao: atual?.updated_at ?? null,
    quantidade_anterior: anteriores.length
  })
  if (erro || !id) return {data:null,error:erro?.message ?? 'Gravação não confirmada.'}
  return {data:{pregaoId:id, itensNovos:atual?0:plano.linhas.length, itensAtualizados:atual?plano.linhas.length:0,
    resumo:[plano.resumo,...falhas].join('\n'),pendencias:plano.avisos.length},error:null}
}

export async function registrarErroAtas(compra:string, erro:string, desde:string) {
  // Uma execução antiga não pode ocultar o relatório de uma sincronização mais recente.
  const {error} = await supabase.from('pregoes').update({erro_atas:erro.slice(0,500)})
    .eq('id_pncp_compra',compra).lte('updated_at',desde)
  if (error) console.warn('Não foi possível registrar a falha da consulta.',error.message)
}
