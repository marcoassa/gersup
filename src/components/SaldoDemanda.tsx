import { quantidade, OPCOES_ESTOQUE, type Saldo } from '@/lib/estoqueDemandas'

export default function SaldoDemanda({ saldo, compacto = false }: { saldo?: Saldo; compacto?: boolean }) {
 if (!saldo?.data_referencia) return <span className="text-xs text-surface-300">Saldo indisponível</span>
 const { situacao, familias } = saldo
 const cor = situacao === 'COM' ? 'text-emerald-300' : situacao === 'SEM' ? 'text-rose-300' : 'text-amber-300'
 const data = saldo.data_referencia.split('-').reverse().join('/')
 const unico = familias.length === 1 && familias[0]
 if (compacto) return <div className="text-xs space-y-1">
  <strong className={cor}>{unico && unico.estoque_lib != null && situacao !== 'CONFERIR'
   ? 'Livre: ' + quantidade(unico.estoque_lib) + ' ' + (unico.unidade || '')
   : OPCOES_ESTOQUE[situacao]}</strong>
  {unico && unico.estoque_res != null && <p>{situacao === 'CONFERIR' ? 'Possível saldo livre: '+quantidade(unico.estoque_lib) : 'Reservado: '+quantidade(unico.estoque_res)}</p>}
  {familias.length > 1 && <p>{familias.length} referências</p>}
  {unico && <p>{unico.componente ? 'Componente '+unico.componente : 'Família '+unico.master}</p>}
  <p className="text-surface-300">{data}</p>
 </div>
 return <section className="rounded-xl border border-surface-600 bg-surface-800 p-4 space-y-2">
  <div className="flex flex-wrap justify-between gap-2"><h3>Estoque CAvEx · {data}</h3><b className={cor}>{OPCOES_ESTOQUE[situacao]}</b></div>
  {familias.some(f => !f.componente && f.estoque_lib != null) && <p className="text-sm text-amber-300">Saldo consolidado da família Master. Confirme o PN e a variante disponíveis antes de considerar a demanda atendida.</p>}
  {familias.length ? <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Componente / Master</th><th>Referência</th><th>Livre</th><th>Reservado</th><th>Total</th><th>Un.</th></tr></thead>
  <tbody>{familias.map((f,i) => <tr key={i}>
   <td>{f.componente || '—'} / {f.master}<p className="text-xs text-surface-300">{f.motivo}</p></td>
   <td className="max-w-xs break-words">{f.mpn}<p className="text-xs text-surface-300">{f.nomenclatura}</p></td>
   <td className="font-semibold">{quantidade(f.estoque_lib)}</td><td>{quantidade(f.estoque_res)}</td><td>{quantidade(f.estoque_total)}</td><td>{f.unidade || '—'}</td>
  </tr>)}</tbody></table></div> : <p className="text-sm">{situacao === 'SEM' ? 'Nenhuma correspondência com saldo livre na última carga para os códigos pesquisados.' : 'Sem vínculo confirmado. Informe um componente do catálogo para consultar o saldo da família.'}</p>}
  <p className="text-xs text-surface-300">O traço indica dado ausente. Confira variante, unidade e quantidade. Outras demandas podem usar o mesmo saldo. O encerramento é manual e não movimenta o estoque.</p>
 </section>
}
