import { cleanCode, normalize, parseNumber } from './csvProcessor'
import type { Demanda } from './demandasModel'

type Referencia = Pick<Demanda, 'id' | 'pn' | 'mpn' | 'cm' | 'descricao'>
export interface SaldoItem {
 master: string
 mpn: string
 nomenclatura: string
 motivo: string
 estoque_lib: number | null
 estoque_res: number | null
 estoque_total: number | null
 unidade?: string
 componente?: string
}

export const OPCOES_ESTOQUE = { COM: 'Com estoque livre', SEM: 'Sem estoque livre localizado', CONFERIR: 'A confirmar' }
export interface Saldo {
 demanda_id: string
 data_referencia: string | null
 situacao: keyof typeof OPCOES_ESTOQUE
 familias: SaldoItem[]
}
const chave = (s: string) => normalize(s).replace(/[^a-z0-9]/g, '')
const valida = (s: string) => s.length >= 5 && /[0-9]/.test(s)
export function referencias(d: Referencia) {
 const especificacao = d.descricao.match(/^(?:ECS|DHS|ECA)\s*\d+[.-]\d+(?:[.-]\d+)?/i)?.[0]
 return [...new Set([d.pn, d.mpn, d.descricao, especificacao || ''].map(chave).filter(valida))]
}

// Guarda somente os componentes pertinentes às demandas, sem lotes, documentos ou localizações.
export function saldosCsv(rows: Record<string,string>[], demandas: Referencia[], dia: string) {
 const grupos = [
  /\bbombona\b/, /\boculos\b.*\b(seguranca|protecao)\b/, /\bluva\b.*\b(isolante|alta tensao)\b/,
  /\bcaixa pallet\b/, /\bfilme\b.*\bstretch\b/, /\bvermiculita\b/,
  /\bmanilha curva\b/, /\bfunil\b.*\bflexivel\b/, /\bnyco grease gn\s*17\b/, /\bardrox\s*6367\b/,
  /\bcinta\b.*\bamarracao\b/, /\blanterna\b.*\bcabeca\b/, /\bbalaclava\b/, /\bkit\b.*\bmitigacao\b/
 ]
 const sugestoes = grupos.map(re => demandas.filter(d => !normalize(d.descricao).includes('cobertura de luva') && re.test(normalize(d.descricao))).map(d => d.id))
 const alvos = new Map<string, Set<string>>()
 const saldos = new Map<string, Map<string, SaldoItem>>()
 for (const d of demandas) {
  saldos.set(d.id, new Map())
  for (const k of referencias(d)) {
   if (!alvos.has(k)) alvos.set(k, new Set())
   alvos.get(k)!.add(d.id)
  }
 }
 for (const r of rows) {
  if (normalize(r.BS_LOCAL || r.LOCAL || r.AMBIENTE) !== 'cavex') continue
  const componente = cleanCode(r.CD_COMPONENTE_FK || r.CD_COMP)
  if (!componente) continue
  const ids = new Set([...(alvos.get(chave(r.PN)) || []), ...(alvos.get(chave(r.MPN)) || [])])
  const exatos = new Set(ids)
  const nome = normalize((r.DESCRICAO || '')+' '+(r.MPN || ''))
  grupos.forEach((re,i) => { if (re.test(nome)) for (const id of sugestoes[i]) ids.add(id) })
  const unidade = (r.UQ_FK || '').trim()
  for (const id of ids) {
   const key = componente + '/' + unidade
   const group = saldos.get(id)!
   const item = group.get(key) ?? {
    master: cleanCode(r.MPN_FAMILIA || r.CD_COMP_MASTER) || componente, componente, unidade,
    mpn: r.MPN || r.PN, nomenclatura: r.DESCRICAO, motivo: exatos.has(id) ? 'PN ou MPN na planilha' : 'Descrição semelhante',
    estoque_lib: 0, estoque_res: 0, estoque_total: 0
   }
   item.estoque_lib = Number(item.estoque_lib) + parseNumber(r.QTD_LIB)
   item.estoque_res = Number(item.estoque_res) + parseNumber(r.QTD_RSV)
   item.estoque_total = item.estoque_lib + item.estoque_res
   group.set(key, item)
  }
 }
 return demandas.map(({id,pn,mpn,cm,descricao}) => ({
  demanda_id:id, pn, mpn, cm, descricao, data_referencia:dia, itens:priorizar([...saldos.get(id)!.values()])
 }))
}

function priorizar(itens: SaldoItem[]) {
 const exatos = itens.filter(i => i.motivo !== 'Descrição semelhante')
 return exatos.length ? exatos : itens
}

export function correspondeSaldo(saldo: Saldo | undefined, filtro: string) {
 return !filtro || saldo?.situacao === filtro
}
export function quantidade(n: number | null | undefined) {
 return n == null ? '—' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits:4 })
}
