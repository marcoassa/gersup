import type { AtaOficial, ItemPregao } from '../types'
import type { ArpDTO, ItemArpDTO, PncpItemDTO } from './comprasGovApi'

const calendario = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
export function hojeBR() {
  return calendario.format(new Date())
}

export function dataISO(v: unknown) {
  const s = String(v ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const date = new Date(s)
  return Number.isFinite(+date) && date.toISOString().startsWith(s) ? s : null
}

export function situacaoAta(i: Partial<ItemPregao>, hoje = hojeBR()) {
  if (/cancel|fracass|desert|revog|anulad|suspens/i.test(i.status_pncp ?? '')) return 'Indisponível'
  if (i.bloqueio_ata) return 'Conferir ata'
  if (!i.id_pncp_ata || !i.numero_ata) return 'Sem ata'
  const fim = dataISO(i.data_vigencia_final)
  const inicio = dataISO(i.data_vigencia_inicial)
  if (!fim || !inicio || fim < inicio) return 'Conferir vigência'
  if (inicio > hoje) return 'Futura'
  return fim < hoje ? 'Vencida' : 'Vigente'
}

export function podeComprar(i: Partial<ItemPregao>, hoje = hojeBR()) {
  return situacaoAta(i, hoje) === 'Vigente' && Number(i.valor_unitario) > 0 && Number(i.saldo_empenho) > 0
}

export function resumoAtas(itens: ItemPregao[], hoje = hojeBR(), publicadas?:AtaOficial[]) {
  const atas = new Map<string,ItemPregao>()
  for (const i of itens) if (i.id_pncp_ata && i.numero_ata) atas.set(i.id_pncp_ata, i)
  const todas:Partial<ItemPregao>[] = publicadas?.length ? publicadas.map(a=>({
    id_pncp_ata:a.id,numero_ata:a.numero,data_vigencia_inicial:a.inicio,data_vigencia_final:a.fim
  })) : Array.from(atas.values())
  const fins = todas.filter(i => situacaoAta(i, hoje) === 'Vigente').map(i => i.data_vigencia_final!).sort()
  // O PNCP pode informar só o intervalo consolidado, sem histórico de prorrogações.
  const longas = todas.filter(i => {
    const ini = dataISO(i.data_vigencia_inicial)
    return ini && i.data_vigencia_final && i.data_vigencia_final > (Number(ini.slice(0,4))+1) + ini.slice(4)
  }).length
  return { total: todas.length, longas, proxima: fins[0], ultima: fins[fins.length-1],
    vencidas: todas.filter(i => situacaoAta(i, hoje) === 'Vencida').length }
}

export type Vencedor = { nome: string; cnpj: string; valor: number; quantidade: number; cancelados?: {cnpj:string;valor:number}[] }
export type LoteAta = { ata: ArpDTO; itens: ItemArpDTO[]; erro?:string }
export type Consulta = { compra: string; lotes: LoteAta[]; catalogo: PncpItemDTO[] }
export const limpar = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const formatar = (s: string) => s.split('-').reverse().join('/')
const positivo = (n: unknown) => Number.isFinite(Number(n)) && Number(n) > 0
const semVencedor = (s: string) => /cancel|desert|fracass|revog|anulad/i.test(s)
const chave = (s: string) => s?.replace(/^0+/, '')

export function quantidadesDivergem(linha: ItemArpDTO) {
  return linha.quantidadeHomologadaItem != null && linha.quantidadeHomologadaVencedor != null &&
    Number(linha.quantidadeHomologadaItem) !== Number(linha.quantidadeHomologadaVencedor)
}

// Em substituições, o campo do vencedor pode superar o quantitativo registrado.
// Se os campos divergem, só aceitar o que o PNCP confirmou para o mesmo CNPJ.
function quantidadeAta(linha: ItemArpDTO | undefined, vencedor: Vencedor | undefined) {
  if (!linha) return NaN
  const item = Number(linha.quantidadeHomologadaItem ?? linha.quantidadeHomologadaVencedor)
  if (!quantidadesDivergem(linha)) return item
  if (!vencedor || !positivo(vencedor.quantidade)) return NaN
  if (item === vencedor.quantidade) return item
  return Number(linha.quantidadeHomologadaVencedor) === vencedor.quantidade ? vencedor.quantidade : NaN
}

export function preparar(consulta: Consulta, atuais: ItemPregao[], vencedores: Map<number,Vencedor>, novo: boolean) {
  const { compra, lotes, catalogo } = consulta
  const avisos: string[] = []
  const bloqueios: {numero_item:number;id:string;versao:string;motivo:string}[] = []
  const pendente = (n:number, motivo:string, bloquear=true)=>{
    avisos.push('Item '+n+' • '+motivo)
    const i = existentes.get(n)
    if (bloquear && i) bloqueios.push({numero_item:n,id:i.id,versao:i.updated_at,motivo})
  }
  const incompleta = 'Consulta de atas incompleta. Tentar novamente.'
  const semVinculo = 'Resultado homologado sem vínculo confirmado com uma ata. Conferir a publicação.'
  const houveFalha = lotes.some(l=>l.erro)
  const mudancas = new Set<string>()
  const porId = new Map<string,ArpDTO>()
  const donos = new Map<string,Set<string>>()
  const existentes = new Map(atuais.map(i => [i.numero_item, i]))
  const candidatos = new Map<number, {ata: ArpDTO, linha: ItemArpDTO, cnpj: string}[]>()
  for (const i of atuais) {
    if (!i.id_pncp_ata) continue
    const set = donos.get(i.id_pncp_ata) ?? new Set<string>()
    set.add(limpar(i.fornecedor_cnpj))
    donos.set(i.id_pncp_ata,set)
  }
  const excluidos = new Set<number>()
  for (const {ata, itens, erro} of lotes) {
    const id = ata.numeroControlePncpAta
    const ini = dataISO(ata.dataVigenciaInicial), fim = dataISO(ata.dataVigenciaFinal)
    if (!id?.startsWith(compra+'-') || !/^\d+\/\d{4}$/.test(ata.numeroAtaRegistroPreco)
      || !ini || !fim || ini > fim || porId.has(id) || ata.cancelado || /cancel|suspens/i.test(ata.statusAta ?? '')) {
      throw new Error('Ata inválida, repetida ou de outra contratação. Cadastro preservado.')
    }
    porId.set(id,ata)
    if (erro) avisos.push('Ata '+ata.numeroAtaRegistroPreco+' • falha na consulta de itens após 3 tentativas. '+erro)
    else if (!itens.length) avisos.push('Ata '+ata.numeroAtaRegistroPreco+' • Compras.gov retornou zero itens.')
    else if (itens.some(l=>!Number(l.numeroItem))) avisos.push('Ata '+ata.numeroAtaRegistroPreco+' • há registros sem número de item.')
    for (const linha of itens) {
      const n = Number(linha.numeroItem)
      if (!Number.isInteger(n) || n < 1) continue
      const controle = linha.numeroControlePncpAta ?? linha.numeroControlePNCPAta
      if (controle !== id || (linha.numeroControlePncpCompra && linha.numeroControlePncpCompra !== compra)) continue
      if (linha.cancelado || linha.itemExcluido || linha.dataHoraExclusao) { excluidos.add(n); continue }
      const cnpj = limpar(linha.niFornecedor ?? linha.cnpjFornecedor ?? linha.cnpjCpfFornecedor ?? linha.niFornecedorVencedor ?? linha.niFornecedorAdjudicado ?? linha.cpfCnpjFornecedor)
      const lista = candidatos.get(n) ?? []
      lista.push({ata,linha,cnpj})
      candidatos.set(n,lista)
    }
  }
  if (!porId.size) throw new Error('Nenhuma ata ativa identificada.')
  const porNumero = new Map(catalogo.map(c => [Number(c.numeroItem),c]))
  if (!catalogo.length || porNumero.size !== catalogo.length || [...porNumero.keys()].some(n => !Number.isInteger(n) || n<1))
    throw new Error('Lista de itens vazia ou ambígua. Cadastro preservado.')
  if (atuais.some(i => !porNumero.has(i.numero_item))) throw new Error('O PNCP omitiu itens cadastrados. Nenhuma gravação.')
  const linhas: Array<Record<string,unknown>> = []
  for (const [n,c] of porNumero) {
    const anterior = existentes.get(n)
    const status = c.situacaoCompraItemNome ?? ''
    if (!novo && !anterior) { avisos.push('Item '+n+' novo. Conferir inclusão.'); continue }
    if (semVencedor(status) && !anterior) {
      linhas.push({numero_item:n, descricao:c.descricao, unidade:c.unidadeMedida || 'UN', status_pncp:status,
        quantidade_licitada:Number(c.quantidade)||0, valor_unitario:0, quantidade_empenhada:0, saldo_empenho:0})
      continue
    }
    if (!/^(Homologado|Adjudicado)$/i.test(status)) {
      if (anterior && semVencedor(status)) {
        if (anterior.status_pncp === status && !anterior.id_pncp_ata) continue
        mudancas.add('Item '+n+' • '+anterior.status_pncp+' → '+status+' no PNCP. Compra indisponível.')
        linhas.push({numero_item:n,id:anterior.id,versao:anterior.updated_at,status_pncp:status,encerrar:true})
        continue
      }
      pendente(n,'Situação do PNCP a conferir ('+(status || 'ausente')+').')
      continue
    }
    const vencedor = vencedores.get(n)
    const original = limpar(anterior?.fornecedor_cnpj)
    const cnpj = limpar(vencedor?.cnpj ?? original)
    if (cnpj.length!==14) { pendente(n,'Fornecedor ausente ou resultado sem vencedor único.'); continue }
    const lista = candidatos.get(n) ?? []
    const valido = lista.length===1 && lista[0].cnpj===cnpj ? lista[0] : undefined
    // Após corrigir os demais itens, uma ata compartilhada indevidamente pode
    // ficar com um único CNPJ. Isso não confirma o último vínculo pendente.
    if (anterior?.bloqueio_ata && !valido && (!lista.length || (lista.length===1 && !lista[0].cnpj)) && !excluidos.has(n)) {
      const falhaSuperada = anterior.bloqueio_ata===incompleta && !houveFalha
      pendente(n,falhaSuperada ? semVinculo : anterior.bloqueio_ata)
      continue
    }
    const id = anterior?.id_pncp_ata
    const cadastrada = id && donos.get(id)?.size===1 && original===cnpj ? porId.get(id) : undefined
    const confirmada = cadastrada && chave(cadastrada.numeroAtaRegistroPreco)===chave(anterior?.numero_ata ?? '') ? cadastrada : undefined
    const apenasSemCnpj = lista.length===1 && !lista[0].cnpj && lista[0].ata===confirmada
    const reativar = !!anterior && semVencedor(anterior.status_pncp ?? '')
    const troca = !!original && cnpj!==original
    const item = valido?.linha
    const qtd = quantidadeAta(item,vencedor)
    const dupla = !!(valido && vencedor && positivo(vencedor.valor) &&
      Number(valido.linha.valorUnitario)===vencedor.valor && positivo(vencedor.quantidade) &&
      qtd===vencedor.quantidade)
    if ((troca || reativar) && (!dupla || (troca && !!anterior?.fornecedor_id) || (troca && !vencedor?.cancelados?.some(r=>r.cnpj===original))
        || Number(anterior?.quantidade_empenhada)>0 || anterior?.data_reajuste ||
        Number(anterior?.quantidade_licitada)!==vencedor?.quantidade)) {
      pendente(n,'Mudança de fornecedor ou reativação exige conferência do resultado, dos empenhos e da quantidade.')
      continue
    }
    if (!lista.length && excluidos.has(n)) { pendente(n,'Item excluído da ata no Compras.gov.'); continue }
    const ata = lista.length && !apenasSemCnpj ? valido?.ata : confirmada
    if (!ata || (confirmada && ata!==confirmada && !dupla) || (id && !porId.has(id) && !dupla)) {
      pendente(n,lista.length>1 ? 'Mais de uma ata candidata. Conferir o vencedor.' :
        lista.length ? 'CNPJ ou identificação da ata diverge do cadastro.' :
        houveFalha ? incompleta :
        id && !porId.has(id) ? 'Ata anterior ausente ou cancelada no PNCP.' :
        semVinculo)
      // Na inclusão, um resultado homologado pode ser exibido para conferência,
      // mas não autoriza compra nem herda a vigência de outra ata.
      if (novo && vencedor && positivo(vencedor.valor) && positivo(vencedor.quantidade)) {
        linhas.push({ numero_item:n, descricao:c.descricao, unidade:c.unidadeMedida || 'UN',
          fornecedor_cnpj:vencedor.cnpj, fornecedor_nome:vencedor.nome, status_pncp:status,
          valor_unitario:vencedor.valor, quantidade_licitada:vencedor.quantidade,quantidade_empenhada:0,saldo_empenho:0 })
      }
      continue
    }
    const fim = dataISO(ata.dataVigenciaFinal)!
    const ini = dataISO(ata.dataVigenciaInicial)!
    if (confirmada===ata && ((anterior?.data_vigencia_final && fim<anterior.data_vigencia_final)
      || (anterior?.data_vigencia_inicial && ini!==anterior.data_vigencia_inicial))) {
      pendente(n,'Redução ou mudança do início da vigência.'); continue
    }
    const vinculo = {numero_item:n, id_pncp_ata:ata.numeroControlePncpAta, numero_ata:ata.numeroAtaRegistroPreco,
      data_vigencia_inicial:ini, data_vigencia_final:fim, fornecedor_cnpj:troca ? vencedor?.cnpj : anterior?.fornecedor_cnpj || vencedor?.cnpj,
      fornecedor_nome:troca ? vencedor?.nome : anterior?.fornecedor_nome || vencedor?.nome, status_pncp:status}
    if (!anterior) {
      const preco = Number(item?.valorUnitario || vencedor?.valor)
      const inicial = item?.quantidadeHomologadaItem == null && item?.quantidadeHomologadaVencedor == null
        ? Number(vencedor?.quantidade) : qtd
      if (!positivo(preco) || !positivo(inicial) || (vencedor && inicial!==vencedor.quantidade)) {
        avisos.push('Item '+n+' sem preço ou quantidade confirmados.'); continue
      }
      const usada = Number(item?.quantidadeEmpenhada)
      const temSaldo = Number.isFinite(usada) && usada>=0 && usada<=inicial && item?.quantidadeEmpenhada!=null
      if (!temSaldo) avisos.push('Item '+n+' sem saldo informado. Conferir antes de comprar.')
      linhas.push({...vinculo,descricao:c.descricao,unidade:c.unidadeMedida || 'UN',valor_unitario:preco,
        quantidade_licitada:inicial,quantidade_empenhada:temSaldo?usada:0,saldo_empenho:temSaldo?inicial-usada:0})
      continue
    }
    if (troca) mudancas.add('Item '+n+' • fornecedor alterado para '+vencedor?.nome)
    if (reativar) mudancas.add('Item '+n+' • resultado reativado pelo PNCP')
    if (id!==vinculo.id_pncp_ata || anterior.data_vigencia_final!==fim)
      mudancas.add('Ata '+vinculo.numero_ata+' até '+formatar(fim))
    const valor = Number(item?.valorUnitarioReajustado)
    const data = dataISO(item?.dataReajuste)
    const aplicar = confirmada===ata && positivo(valor) && data && data<=hojeBR() && data>(anterior.data_reajuste ?? '') && valor!==Number(anterior.valor_unitario)
    const corrigir = Number(anterior.quantidade_licitada)===vencedor?.quantidade && !aplicar && !anterior.data_reajuste && dupla && vencedor &&
      vencedor.valor!==Number(anterior.valor_unitario) && (troca || reativar ||
        vencedor.cancelados?.some(r=>r.valor===Number(anterior.valor_unitario)) ||
        Number(c.valorUnitarioEstimado)===Number(anterior.valor_unitario))
    if (corrigir) mudancas.add('Item '+n+' • preço confirmado no resultado e na ata. R$ '+anterior.valor_unitario+' → R$ '+vencedor.valor)
    else if (aplicar) mudancas.add('Item '+n+' • R$ '+Number(anterior.valor_unitario).toFixed(2)+' → R$ '+valor.toFixed(2))
    else if (positivo(item?.valorUnitario) && Number(item?.valorUnitario)!==Number(anterior.valor_unitario))
      pendente(n, 'Preço local R$ '+anterior.valor_unitario+' diverge da ata (R$ '+item?.valorUnitario+'). Conferir antes da compra.')
    const usada = Number(item?.quantidadeEmpenhada)
    const saldo = Number(anterior.saldo_empenho)
    const delta = usada - Number(anterior.quantidade_empenhada)
    // Só baixar consumo adicional para o mesmo vínculo quando os saldos são comparáveis.
    const baixar = confirmada===ata && Number.isFinite(delta) && delta>0 && delta<=saldo &&
      qtd===Number(anterior.quantidade_licitada) && (!vencedor || qtd===vencedor.quantidade) && usada<=qtd
    if (baixar) mudancas.add('Item '+n+' • saldo '+saldo+' → '+(saldo-delta))
    else if (item && (positivo(qtd) && qtd!==Number(anterior.quantidade_licitada) || item.quantidadeEmpenhada!=null && delta!==0))
      avisos.push('Item '+n+' com quantidade divergente. Saldo preservado.')
    linhas.push({...vinculo,id:anterior.id,versao:anterior.updated_at,
      ...(dupla ? {confirmacao:{cnpj,valor:vencedor?.valor,quantidade:vencedor?.quantidade}} : {}),
      ...(corrigir ? {valor_unitario:vencedor.valor,correcao:true} : {}),
      ...(aplicar ? {valor_unitario:valor,data_reajuste:data} : {}),
      ...(baixar ? {quantidade_empenhada:usada,saldo_empenho:saldo-delta} : {})})
  }
  if (novo && linhas.length!==catalogo.length) throw new Error('Importação incompleta. '+avisos.slice(0,4).join(' '))
  const vencidas = Array.from(porId.values()).filter(a=>a.dataVigenciaFinal<hojeBR()).map(a=>a.numeroAtaRegistroPreco)
  const resumo = [linhas.length+' itens conferidos',...mudancas,
    ...(vencidas.length ? ['Vencidas • '+vencidas.join(', ')] : []),
    ...(avisos.length ? ['Conferir '+avisos.length+' pendência(s)',...avisos] : [])].join('\n')
  const atas = [...porId.values()].map(a=>({id:a.numeroControlePncpAta,numero:a.numeroAtaRegistroPreco,
    inicio:dataISO(a.dataVigenciaInicial)!,fim:dataISO(a.dataVigenciaFinal)!}))
  return {linhas, avisos, resumo, atas, bloqueios, mudancas:[...mudancas]}
}
