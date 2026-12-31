// ─── Enums ───────────────────────────────────────────────────────────────────

export type StatusPregao = 'ATIVO' | 'A_VENCER' | 'VENCIDO'
export type StatusItem = 'DISPONIVEL' | 'CRITICO' | 'ESGOTADO'
export type PosFamilia = 'MASTER' | 'EQUIVALENTE'
export type StatusPedido = 'RASCUNHO' | 'CONFIRMADO' | 'CANCELADO'
export type TipoMovimentacao = 'EMPENHO' | 'ESTORNO' | 'AJUSTE'
export type CriticidadeCompra = 'CRITICO' | 'BAIXO' | 'NORMAL' | 'ALTO' | 'SEM_HIST'

// ─── Entidades base (espelham tabelas do Supabase) ───────────────────────────

export interface Fornecedor {
  id: string
  cnpj: string
  razao_social: string
  nome_fantasia: string | null
  contato: string | null
  email: string | null
  impedido_empenho?: boolean
  motivo_impedimento?: string | null
  created_at: string
}

export interface FornecedorConsolidado {
  id?: string
  cnpj: string
  clean_cnpj: string
  razao_social: string
  nome_fantasia?: string | null
  contato?: string | null
  email?: string | null
  impedido_empenho: boolean
  motivo_impedimento?: string | null
  total_itens: number
  total_pregoes: number
  pregoes: string[]
}

export interface AtaOficial { id:string; numero:string; inicio:string; fim:string }
export interface RelatorioAtas {
  em:string
  conferidos:number
  avisos:string[]
  mudancas:string[]
}

export interface Pregao {
  atas_pncp?: AtaOficial[]
  relatorio_atas?: RelatorioAtas | null
  erro_atas?: string | null
  id: string
  id_pncp_compra?: string
  numero_pregao: string
  objeto: string
  nup: string | null           // Número Único de Processo
  data_abertura: string | null
  data_vencimento: string
  valor_total: number
  valor_empenhado: number
  fornecedor_id: string | null
  observacoes: string | null
  created_at: string
  updated_at: string
  // joins
  fornecedor?: Fornecedor
  itens?: ItemPregao[]
}

export interface ItemPregao {
  bloqueio_ata?: string | null
  id_pncp_ata?: string | null
  numero_ata?: string | null
  data_vigencia_inicial?: string | null
  data_vigencia_final?: string | null
  valor_original?: number | null
  data_reajuste?: string | null
  historico_ata?: Array<{em:string; ate:string; valor:number; saldo:number; ata:string; fornecedor?:string; situacao?:string; novaSituacao?:string}>
  id: string
  pregao_id: string
  numero_item: number
  descricao: string
  descricao_tr: string | null
  unidade: string
  quantidade_licitada: number
  quantidade_empenhada: number
  saldo_empenho: number
  valor_unitario: number
  fornecedor_id: string | null
  fornecedor_nome?: string | null
  fornecedor_cnpj?: string | null
  cd_comp_master: string | null
  cm?: string | null
  status_pncp: string | null
  created_at: string
  updated_at: string
  // joins
  fornecedor?: Fornecedor
  produto?: Produto
}

export interface Produto {
  id: string
  cd_comp: string
  cd_comp_master: string | null
  pn: string | null
  mpn: string | null
  nomenclatura: string
  fabricante: string | null
  cm?: string | null
  nd: string | null
  si: string | null
  dt_aprov_cadastro: string | null
  aquisicoes: string | null
  pos_familia: PosFamilia
  mercado: string
  ativo: boolean
  preco_estimado?: number
  created_at: string
  updated_at: string
  // computed/joins
  equivalentes?: Produto[]
  estoque?: Estoque[]
}

export interface Estoque {
  id: string
  cd_comp: string
  ambiente: string
  estoque_lib: number
  estoque_res: number
  estoque_total: number
  data_referencia: string | null
  updated_at: string
}

export interface Fornecimento {
  id: string
  cd_comp: string
  cd_comp_master: string | null
  ano: number
  data: string | null
  quantidade: number
  solicitante: string | null
  ambiente: string | null
  created_at: string
}

export interface PedidoEmpenho {
  id: string
  pregao_id: string
  fornecedor_id: string
  status: StatusPedido
  valor_total: number
  observacoes: string | null
  criado_em: string
  atualizado_em: string
  // joins
  pregao?: Pregao
  fornecedor?: Fornecedor
  itens?: ItemPedidoEmpenho[]
}

export interface ItemPedidoEmpenho {
  id: string
  pedido_id: string
  item_pregao_id: string
  quantidade: number
  valor_unitario: number
  valor_total: number
  // joins
  item_pregao?: ItemPregao
}

export interface MovimentacaoSaldo {
  id: string
  item_pregao_id: string
  pedido_id: string | null
  tipo: TipoMovimentacao
  quantidade: number
  saldo_antes: number
  saldo_depois: number
  observacoes: string | null
  criado_em: string
}

// ─── View Models (dados enriquecidos para UI) ─────────────────────────────────

export interface PregaoCard extends Pregao {
  status: StatusPregao
  percentual_empenhado: number
  saldo_disponivel: number
  quantidade_itens: number
  itens_criticos: number
  itens_esgotados: number
  dias_para_vencer: number
}

export interface ItemPregaoEnriquecido extends ItemPregao {
  status_item: StatusItem
  percentual_saldo: number
}

export interface ProdutoMaster extends Produto {
  estoque_total_familia: number
  estoque_lib_familia: number
  qtd_equivalentes: number
  media_mensal: number
  cobertura_meses: number
}

export interface PregaoDisponivel {
  id: string
  numero_item: number
  numero_pregao: string
  descricao: string
  descricao_tr?: string | null
  valor_unitario: number
  saldo_empenho: number
  fornecedor_nome?: string | null
  fornecedor_cnpj?: string | null
  impedido?: boolean
  motivo_impedimento?: string | null
}

export interface PedidoPendenteOrigem {
  pedido_id: string
  pedido_numero: number
  quantidade: number
  status?: string
}

export interface ItemCompras {
  cd_comp_master: string
  nomenclatura: string
  pn: string | null
  mpn: string | null
  nd: string | null
  si: string | null
  cm: string | null
  estoque_atual: number
  pedidos_pendentes: number
  pedidos_pendentes_detalhes?: PedidoPendenteOrigem[]
  saldo_pregoes: number
  custo_unitario_pregao: number | null
  media_mensal: number
  cobertura_meses: number
  anos_com_consumo: number
  tem_pregao_ativo: boolean
  tem_fornecedor_impedido?: boolean
  motivo_impedimento?: string | null
  quantidade_sugerida: number
  criticidade: CriticidadeCompra
  quantidade_licitada?: number
  quantidade_empenhada?: number
  // Todos os pregões ativos disponíveis para o master
  pregoes_disponiveis: PregaoDisponivel[]
  // Dados do item do pregão ativo principal/selecionado (usado de fallback para o pedido)
  item_pregao_id: string | null
  numero_item_pregao: number | null
  numero_pregao_ativo: string | null
  descricao_pregao_ativo: string | null
}

export interface ItemPlanejamento {
  cd_comp_master: string
  nomenclatura: string
  pn: string | null
  mpn: string | null
  nd: string
  si: string
  nd_si: string
  quantidade_licitar: number
  estoque_atual: number
  saldo_pregoes: number
  cobertura_meses: number
  media_anual_ponderada: number
}

// ─── Carrinho ─────────────────────────────────────────────────────────────────

export interface ItemCarrinho {
  item_pregao: ItemPregao
  quantidade: number
  pregao: Pregao
  fornecedor: Fornecedor
}

export interface GrupoPedido {
  pregao: Pregao
  fornecedor: Fornecedor
  itens: ItemCarrinho[]
  valor_total: number
}

// ─── Filtros ──────────────────────────────────────────────────────────────────

export interface FiltrosCompras {
  min_anos_consumo: 0 | 2 | 3 | 4
  media_mensal_min: 0.5 | 1 | 2 | 5
  cobertura_alvo: 6 | 12 | 18 | 24
  so_com_consumo_recorrente: boolean
  pregao_ativo?: 'TODOS' | 'SIM' | 'NAO' | 'IMPEDIDO'
  criticidade?: 'TODAS' | CriticidadeCompra
  si?: string
  status_pedidos_pregao?: 'TODOS' | 'COM_PEDIDOS' | 'COM_SALDO' | 'SEM_SALDO'
  pagina: number
  por_pagina: number
}

export interface FiltrosDiagonal {
  ano_inicio?: number
  ano_fim?: number
  status?: StatusPregao[]
}

// ─── Modificadores de Dados (overrides do planejamento) ───────────────────────

export interface ModificadorPlanejamento {
  id: string
  cd_comp_master: string
  ignorar: boolean | null
  nomenclatura_override: string | null
  media_anual_override: number | null
  preco_unitario_override: number | null
  estoque_override: number | null
  observacao: string | null
  criado_por: string | null
  created_at: string
  updated_at: string
}

// ─── Notas de Crédito ─────────────────────────────────────────────────────────

export type StatusNotaCredito = 'ATIVA' | 'ENCERRADA'

export interface NotaCredito {
  id: string
  numero_nc: string | null     // Formato: aaaaNCxxxxxx (ex: 2026NC409600)
  data_emissao: string | null  // Data de emissão da NC (ISO: YYYY-MM-DD)
  ug_emitente: string | null   // UG que emitiu a NC (ex: 160504)
  ptres: string
  fonte_recursos: string
  natureza_despesa: string
  ugr: string
  plano_interno: string
  si: string          // SI específico vinculado à NC (manual para PIs com múltiplos SIs)
  valor: number
  descricao: string | null
  status: StatusNotaCredito
  created_at: string
  updated_at: string
}

// ─── Pedidos de Compra ──────────────────────────────────────────────────

export type StatusPedidoCompra = 'RASCUNHO' | 'FINALIZADO' | 'ENTREGUE' | 'CANCELADO'

export interface RegistroRecebimentoControle {
  line: number
  nf: string
  date: string
  status: string
  controle?: string | null
  material?: string | null
  obs?: string | null
}

export interface ConferenciaRecebimento {
  status: 'integrado_estoque' | 'recebimento_pendente' | 'sem_discriminacao' | 'sem_registro'
  status_controle: string
  conferido_em: string
  data_referencia_ne: string
  origem_data_ne: string
  prazo_entrega: string
  regra_prazo: string
  fonte_url: string
  recebimentos: RegistroRecebimentoControle[]
  recebimentos_sem_discriminacao: RegistroRecebimentoControle[]
  ressalvas: string[]
  validacao_vinculo_pendente: boolean
}

/** Cada registro mantém o NUP do processo de aquisição, mesmo sem NE definida. */
export interface EmpenhoSped {
  recebimento_controle?: ConferenciaRecebimento
  numero?: string | null
  ano?: number
  ug?: string | null
  nup?: string | null
  processo_url?: string | null
  documento_url?: string | null
  requisicao?: string | null
  status?: string | null
  fonte_numero?: string | null
  ressalvas?: string | null
  conferido_em?: string | null
  nota_anexada?: boolean
  candidatos?: Array<{ numero?: string | null; ug?: string | null; fonte?: string | null }>
}

export interface ItemPedidoCompra {
  id: string
  pedido_id: string
  item_pregao_id: string | null
  cd_comp_master: string
  nomenclatura: string | null
  descricao_pregao: string | null
  descricao_tr: string | null
  pn: string | null
  mpn: string | null
  nd: string | null
  si: string | null
  cm: string | null
  numero_pregao: string | null
  numero_item: number | null
  valor_unitario: number
  quantidade: number
  valor_total: number
  fornecedor_nome: string | null
  fornecedor_cnpj: string | null
  empenhos_sped?: EmpenhoSped[] | null
  entregue_em?: string | null
}

export interface PedidoCompra {
  id: string
  numero: number
  status: StatusPedidoCompra
  observacoes: string | null
  valor_total: number
  criado_por: string | null
  criado_em: string
  atualizado_em: string
  itens?: ItemPedidoCompra[]
}

// Item do carrinho enriquecido (estado em Compras.tsx)
export interface ItemCarrinhoEnriquecido {
  qtd: number
  si: string | null
  custo: number
  item_pregao_id: string | null
  numero_item: number | null
  numero_pregao: string | null
  nomenclatura: string
  pn: string | null
  mpn: string | null
  nd: string | null
  cm: string | null
  valor_unitario: number
}
