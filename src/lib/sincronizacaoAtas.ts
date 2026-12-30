import type { ItemPregao } from '../types'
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

export function resumoAtas(itens: ItemPregao[], hoje = hojeBR()) {
  const atas = new Map<string,ItemPregao>()
  for (const i of itens) if (i.id_pncp_ata && i.numero_ata) atas.set(i.id_pncp_ata, i)
  const todas = Array.from(atas.values())
  const fins = todas.filter(i => situacaoAta(i, hoje) === 'Vigente').map(i => i.data_vigencia_final!).sort()
  // O PNCP pode informar só o intervalo consolidado, sem histórico de prorrogações.
  const longas = todas.filter(i => {
    const ini = dataISO(i.data_vigencia_inicial)
    return ini && i.data_vigencia_final && i.data_vigencia_final > (Number(ini.slice(0,4))+1) + ini.slice(4)
  }).length
  return { total: todas.length, longas, proxima: fins[0], ultima: fins[fins.length-1],
    vencidas: todas.filter(i => situacaoAta(i, hoje) === 'Vencida').length }
}

export type Vencedor = { nome: string; cnpj: string; valor: number; quantidade: number }
export type LoteAta = { ata: ArpDTO; itens: ItemArpDTO[] }
export type Consulta = { compra: string; lotes: LoteAta[]; catalogo: PncpItemDTO[] }
export const limpar = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const formatar = (s: string) => s.split('-').reverse().join('/')
const positivo = (n: unknown) => Number.isFinite(Number(n)) && Number(n) > 0
const semVencedor = (s: string) => /cancel|desert|fracass|revog|anulad/i.test(s)
const chave = (s: string) => s?.replace(/^0+/, '')

export function preparar(consulta: Consulta, atuais: ItemPregao[], vencedores: Map<number,Vencedor>, novo: boolean) {
  const { compra, lotes, catalogo } = consulta
  const avisos: string[] = []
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
  for (const {ata, itens} of lotes) {
    const id = ata.numeroControlePncpAta
    const ini = dataISO(ata.dataVigenciaInicial), fim = dataISO(ata.dataVigenciaFinal)
    if (!id?.startsWith(compra+'-') || !/^\d+\/\d{4}$/.test(ata.numeroAtaRegistroPreco)
      || !ini || !fim || ini > fim || porId.has(id) || ata.cancelado || /cancel|suspens/i.test(ata.statusAta ?? '')) {
      throw new Error('Ata inválida, repetida ou de outra contratação. Cadastro preservado.')
    }
    porId.set(id,ata)
    for (const linha of itens) {
      const n = Number(linha.numeroItem)
      if (!Number.isInteger(n) || n < 1 || linha.cancelado) continue
      const controle = linha.numeroControlePncpAta ?? linha.numeroControlePNCPAta
      if (controle !== id || (linha.numeroControlePncpCompra && linha.numeroControlePncpCompra !== compra)) continue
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
      if (anterior && semVencedor(status) && anterior.status_pncp === status && !anterior.id_pncp_ata) continue
      avisos.push('Item '+n+' com situação a conferir ('+(status || 'ausente')+').')
      continue
    }
    const vencedor = vencedores.get(n)
    const original = limpar(anterior?.fornecedor_cnpj)
    const cnpj = limpar(vencedor?.cnpj ?? original)
    if (cnpj.length!==14 || (original && cnpj!==original) || (anterior && semVencedor(anterior.status_pncp ?? ''))) {
      avisos.push('Item '+n+' sem vencedor inequívoco.'); continue
    }
    const lista = candidatos.get(n) ?? []
    const valido = lista.length===1 && lista[0].cnpj===cnpj ? lista[0] : undefined
    const id = anterior?.id_pncp_ata
    const cadastrada = id && donos.get(id)?.size===1 && original===cnpj ? porId.get(id) : undefined
    const confirmada = cadastrada && chave(cadastrada.numeroAtaRegistroPreco)===chave(anterior?.numero_ata ?? '') ? cadastrada : undefined
    const apenasSemCnpj = lista.length===1 && !lista[0].cnpj && lista[0].ata===confirmada
    const ata = lista.length && !apenasSemCnpj ? valido?.ata : confirmada
    if (!ata || (confirmada && ata!==confirmada) || (id && !porId.has(id))) {
      avisos.push('Item '+n+' sem vínculo único entre ata e CNPJ.')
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
    if (confirmada && ((anterior?.data_vigencia_final && fim<anterior.data_vigencia_final)
      || (anterior?.data_vigencia_inicial && ini!==anterior.data_vigencia_inicial))) {
      avisos.push('Item '+n+' com redução ou mudança do início da vigência.'); continue
    }
    const vinculo = {numero_item:n, id_pncp_ata:ata.numeroControlePncpAta, numero_ata:ata.numeroAtaRegistroPreco,
      data_vigencia_inicial:ini, data_vigencia_final:fim, fornecedor_cnpj:anterior?.fornecedor_cnpj || vencedor?.cnpj,
      fornecedor_nome:anterior?.fornecedor_nome || vencedor?.nome, status_pncp:status}
    const item = valido?.linha
    if (!anterior) {
      const preco = Number(item?.valorUnitario || vencedor?.valor)
      const qtd = Number(item?.quantidadeHomologadaVencedor ?? item?.quantidadeHomologadaItem ?? vencedor?.quantidade)
      if (!positivo(preco) || !positivo(qtd)) { avisos.push('Item '+n+' sem preço ou quantidade confirmados.'); continue }
      const usada = Number(item?.quantidadeEmpenhada)
      const temSaldo = Number.isFinite(usada) && usada>=0 && usada<=qtd && item?.quantidadeEmpenhada!=null
      if (!temSaldo) avisos.push('Item '+n+' sem saldo informado. Conferir antes de comprar.')
      linhas.push({...vinculo,descricao:c.descricao,unidade:c.unidadeMedida || 'UN',valor_unitario:preco,
        quantidade_licitada:qtd,quantidade_empenhada:temSaldo?usada:0,saldo_empenho:temSaldo?qtd-usada:0})
      continue
    }
    if (id!==vinculo.id_pncp_ata || anterior.data_vigencia_final!==fim)
      mudancas.add('Ata '+vinculo.numero_ata+' até '+formatar(fim))
    const valor = Number(item?.valorUnitarioReajustado)
    const data = dataISO(item?.dataReajuste)
    const aplicar = !!confirmada && positivo(valor) && data && data<=hojeBR() && data>(anterior.data_reajuste ?? '') && valor!==Number(anterior.valor_unitario)
    if (aplicar) mudancas.add('Item '+n+' • R$ '+Number(anterior.valor_unitario).toFixed(2)+' → R$ '+valor.toFixed(2))
    else if (positivo(item?.valorUnitario) && Number(item?.valorUnitario)!==Number(anterior.valor_unitario))
      avisos.push('Item '+n+' com preço divergente. Preço anterior mantido.')
    const usada = Number(item?.quantidadeEmpenhada)
    const qtd = Number(item?.quantidadeHomologadaVencedor ?? item?.quantidadeHomologadaItem)
    const saldo = Number(anterior.saldo_empenho)
    const delta = usada - Number(anterior.quantidade_empenhada)
    const baixar = !!confirmada && Number.isFinite(delta) && delta>0 && delta<=saldo && qtd===Number(anterior.quantidade_licitada) && usada<=qtd
    if (baixar) mudancas.add('Item '+n+' • saldo '+saldo+' → '+(saldo-delta))
    else if (item && (positivo(qtd) && qtd!==Number(anterior.quantidade_licitada) || item.quantidadeEmpenhada!=null && delta!==0))
      avisos.push('Item '+n+' com quantidade divergente. Saldo preservado.')
    linhas.push({...vinculo,id:anterior.id,versao:anterior.updated_at,
      ...(aplicar ? {valor_unitario:valor,data_reajuste:data} : {}),
      ...(baixar ? {quantidade_empenhada:usada,saldo_empenho:saldo-delta} : {})})
  }
  if (novo && linhas.length!==catalogo.length) throw new Error('Importação incompleta. '+avisos.slice(0,4).join(' '))
  const vencidas = Array.from(porId.values()).filter(a=>a.dataVigenciaFinal<hojeBR()).map(a=>a.numeroAtaRegistroPreco)
  const resumo = [linhas.length+' itens conferidos',...mudancas,
    ...(vencidas.length ? ['Vencidas • '+vencidas.join(', ')] : []),
    ...(avisos.length ? ['Conferir '+avisos.length+' pendência(s)',...avisos] : [])].join('\n')
  return {linhas, avisos, resumo}
}
