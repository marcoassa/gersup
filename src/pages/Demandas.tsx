import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ClipboardList, Download, Plus, RefreshCw, Search } from 'lucide-react'
import SaldoDemanda from '@/components/SaldoDemanda'
import { OPCOES_ESTOQUE, correspondeSaldo, type Saldo } from '@/lib/estoqueDemandas'
import { listarSaldos, criarDemanda, listarDemandas } from '@/lib/demandas'
import { FILTRO_ACOMPANHAMENTO, acompanhamento, hojeLocal, buscaDemanda, ESTADOS, PRIORIDADES, VIGENCIAS, referenciasVigentes, vigenciaEfetiva, texto } from '@/lib/demandasModel'
import type { Demanda } from '@/lib/demandasModel'
import DemandaDetalhes from '@/components/DemandaDetalhes'

export default function Demandas() {
 const [rows, setRows] = useState<Demanda[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
 const [busca, setBusca] = useState(''), [grupo, setGrupo] = useState(''), [estado, setEstado] = useState(''), [vigencia, setVigencia] = useState(''), [fonte, setFonte] = useState(''), [estoque, setEstoque] = useState(''), [abertas, setAbertas] = useState(false), [page, setPage] = useState(1)
 const [saldos, setSaldos] = useState<Record<string,Saldo>>({})
 const [atualizacao, atualizar] = useState(0)
 const [erroEstoque, setErroEstoque] = useState('')
 const [consultando, setConsultando] = useState(true)
 useEffect(() => {
  let active = true
  listarSaldos().then(data => { if (active) { setSaldos(data); setErroEstoque('') } })
   .catch(() => { if (active) { setSaldos({}); setErroEstoque('Falha ao consultar estoque. Atualize para tentar novamente.') } })
   .finally(() => { if (active) setConsultando(false) })
  return () => { active = false }
 }, [atualizacao])
 function recarregarEstoque() { setConsultando(true); setSaldos({}); atualizar(n => n+1) }
 const [selected, setSelected] = useState<Demanda | null>(null), [novo, setNovo] = useState(false)
 const [descricao, setDescricao] = useState(''), [requisitante, setRequisitante] = useState(''), [origem, setOrigem] = useState('Manual'), [quantidade, setQuantidade] = useState(''), [saving, setSaving] = useState(false)
 async function carregar() { recarregarEstoque(); setLoading(true); setError(''); try { setRows(await listarDemandas()) } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar as demandas. Tente atualizar.') } finally { setLoading(false) } }
 useEffect(() => { let active = true; listarDemandas().then(data => { if (active) setRows(data) }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'Não foi possível carregar as demandas.') }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [])
 const [situacao, setSituacao] = useState('')
 const hoje = hojeLocal()
 const posicoes = useMemo(() => new Map(rows.map(d => [d.id, acompanhamento(d, hoje)])), [rows, hoje])
 const base = useMemo(() => rows.filter(d => buscaDemanda(d, busca) && (!grupo || d.grupo === grupo) && (!estado || d.estado_demanda === estado) && (!vigencia || vigenciaEfetiva(d) === vigencia) && (!fonte || d.situacao_fonte === fonte) && (!abertas || d.estado_demanda !== 'ATENDIDA') && correspondeSaldo(saldos[d.id], estoque)), [rows, busca, grupo, estado, vigencia, fonte, abertas, saldos, estoque])
 const totais = useMemo(() => {
  const counts: Record<string,number> = {}
  for (const d of base) { const k = posicoes.get(d.id)!; counts[k] = (counts[k] ?? 0) + 1 }
  return counts
 }, [base, posicoes])
 const filtered = useMemo(() => situacao ? base.filter(d => posicoes.get(d.id) === situacao) : base, [base, situacao, posicoes])
 const max = Math.max(1, Math.ceil(filtered.length / 30)), current = Math.min(page, max)
 const filter = (setter: (s: string) => void) => (v: string) => { setter(v); setPage(1) }
 function exportar() { const blob = new Blob([JSON.stringify({ exportado_em: new Date().toISOString(), criterio: 'Registros por origem; não somar duplicidades ou variantes sem validação.', registros: filtered.map(d => ({...d, situacao_acompanhamento: posicoes.get(d.id) === 'PENDENTE' ? null : FILTRO_ACOMPANHAMENTO[posicoes.get(d.id)!], estoque_cavex:saldos[d.id] || null})) }, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'demandas-gersup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }
 return <div className="space-y-5">
  <div className="flex justify-between items-start gap-4 flex-wrap"><div><h1 className="text-2xl flex gap-2 items-center"><ClipboardList />Demandas</h1><p className="text-sm text-surface-300 mt-2">Necessidades, compras e entregas com fontes e acompanhamento por item.</p></div><div className="flex gap-2"><button className="btn-secondary" onClick={() => void carregar()} disabled={loading || consultando}><RefreshCw size={16} />Atualizar</button><button className="btn-primary" onClick={() => setNovo(!novo)}><Plus size={16} />Nova demanda</button></div></div>
  <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">{[[rows.length, 'Registros por origem'], [consultando || erroEstoque ? '—' : rows.filter(r => r.estado_demanda !== 'ATENDIDA' && saldos[r.id]?.situacao === 'COM').length, 'Não encerradas com saldo livre'], [rows.filter(r => r.estado_demanda === 'ATENDIDA').length, 'Encerradas'], [rows.filter(r => posicoes.get(r.id) === 'RECEBIMENTO').length, 'Aguardando entrega']].map(([n,label]) => <div key={label} className="stat-card"><b className="stat-value">{loading ? '…' : n}</b><span className="stat-label">{label}</span></div>)}</div>
  <div className="flex gap-3 bg-amber-950/30 border border-amber-700/60 rounded-xl p-4"><AlertTriangle className="text-amber-300 shrink-0" size={20} /><p className="text-sm">O filtro considera o saldo livre do componente ou da família Master no CAvEx. O mesmo saldo pode atender a várias solicitações. “Sem estoque livre localizado” inclui códigos ausentes na última carga. “A confirmar” indica vínculo incerto ou identificação insuficiente. Confira unidade e variante antes de encerrar.</p></div>
  {erroEstoque && <p role="alert" className="text-amber-300">{erroEstoque}</p>}
  {error && <p role="alert" className="text-red-300 border border-red-700 p-4 rounded-lg">{error}</p>}
  {novo && <form className="card space-y-3" onSubmit={async e => { e.preventDefault(); setSaving(true); setError(''); try { const d = await criarDemanda(descricao.trim(), requisitante.trim(), origem.trim() || 'Manual', quantidade.trim()); setRows(old => [...old, d]); setSelected(d); recarregarEstoque(); setNovo(false); setDescricao(''); setRequisitante(''); setQuantidade('') } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível criar a demanda.') } finally { setSaving(false) } }}><h2>Nova demanda</h2><label className="block text-sm">Material ou serviço<input required className="input mt-1" value={descricao} onChange={e => setDescricao(e.target.value)} /></label><div className="grid md:grid-cols-3 gap-3">{[['Requisitante', requisitante, setRequisitante], ['Origem / grupo', origem, setOrigem], ['Quantidade e unidade', quantidade, setQuantidade]].map(([l,v,s]) => <label key={String(l)} className="text-sm">{String(l)}<input className="input mt-1" value={String(v)} onChange={e => (s as (v: string) => void)(e.target.value)} /></label>)}</div><p className="text-sm">A nova demanda ficará em aberto.</p><button className="btn-primary" disabled={saving || !descricao.trim()}>{saving ? 'Criando…' : 'Criar demanda'}</button> <button type="button" className="btn-secondary" disabled={saving} onClick={() => setNovo(false)}>Cancelar</button></form>}
  <div className="card space-y-3"><label className="flex gap-3 items-center"><Search size={18} /><input aria-label="Buscar demandas" className="input" placeholder="Material, CM, PN, MPN, requisitante, pedido, NE ou NUP…" value={busca} onChange={e => filter(setBusca)(e.target.value)} /></label>
   <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3">{[['Estoque CAvEx', estoque, setEstoque, OPCOES_ESTOQUE], ['Origem', grupo, setGrupo, Object.fromEntries([...new Set(rows.map(r => r.grupo))].sort().map(x => [x,x]))], ['Situação da demanda', estado, setEstado, ESTADOS], ['Pregão em vigência', vigencia, setVigencia, VIGENCIAS], ['Conclusão na fonte', fonte, setFonte, Object.fromEntries([...new Set(rows.map(r => r.situacao_fonte))].sort().map(x => [x,x]))]].map(([label,v,s,opts]) => <label className="text-xs" key={String(label)}>{String(label)}<select aria-label={String(label)} className="input mt-1" value={String(v)} onChange={e => filter(s as (v:string)=>void)(e.target.value)}><option value="">{s === setEstoque ? 'Todos' : 'Todas'}</option>{Object.entries(opts as Record<string,string>).map(([k,l]) => <option key={k} value={k}>{l}</option>)}</select></label>)}</div>
   <div className="flex justify-between items-center gap-3 flex-wrap"><label className="text-sm flex gap-2"><input type="checkbox" checked={abertas} onChange={e => { setAbertas(e.target.checked); setPage(1) }} />Ocultar encerradas</label><button type="button" className="text-sm text-primary-300 underline" onClick={() => { setEstoque('COM'); setAbertas(true); setEstado(''); setSituacao(''); setPage(1) }}>Ver não encerradas com saldo livre</button><button className="btn-secondary" onClick={exportar} disabled={loading || consultando || !filtered.length}><Download size={16} />Exportar filtrados</button></div>
  </div>
  <section className="card space-y-3" aria-label="Acompanhamento das demandas">
   <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Acompanhamento</h2>
    <button type="button" onClick={() => filter(setSituacao)('')} className="text-sm text-primary-300 underline" aria-pressed={!situacao}>Todas ({base.length})</button>
   </div>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
    {Object.entries(FILTRO_ACOMPANHAMENTO).map(([key,label]) => <button type="button" key={key} aria-pressed={situacao === key}
     className={'rounded-lg border px-3 py-2 flex gap-3 items-center text-sm text-left ' + (situacao === key ? 'border-primary-400 bg-primary-500/20 text-white' : 'border-surface-600 hover:border-primary-400 text-surface-200')}
     onClick={() => filter(setSituacao)(situacao === key ? '' : key)}>
     <span className="font-semibold text-lg tabular-nums text-primary-300">{totais[key] || 0}</span>{label}
    </button>)}
   </div>
   <p className="text-xs text-surface-300">Os totais consideram os filtros acima. Registros sem classificação precisam de conferência. A vigência da ata não garante saldo disponível.</p>
  </section>
  <p className="text-sm text-surface-300" aria-live="polite">{filtered.length} de {rows.length} registros · página {current} de {max}</p>
  <div className="card !p-0 overflow-x-auto"><table className="table-base"><thead><tr><th>Material / origem</th><th>Identificação</th><th>Requisitante / quantidade</th><th>Estoque CAvEx</th><th>Situação da demanda</th><th>Pregão em vigência</th><th>Próxima ação</th></tr></thead><tbody>{loading || (estoque && consultando) ? <tr><td colSpan={7}>Carregando demandas…</td></tr> : filtered.length === 0 ? <tr><td colSpan={7}>Nenhuma demanda encontrada para estes filtros.</td></tr> : filtered.slice((current - 1) * 30, current * 30).map(d => <tr key={d.id}><td className="min-w-[250px] max-w-[400px]"><button className="text-left font-semibold text-primary-300 hover:underline" onClick={() => setSelected(d)}>{d.descricao.length > 170 ? d.descricao.slice(0,170) + '…' : d.descricao}</button><p className="text-xs mt-2 text-surface-300">{d.codigo.startsWith('DEM-N-') ? 'Cadastro manual' : d.codigo} · {d.grupo}</p><button className="text-xs text-primary-300 underline mt-2" onClick={() => setSelected(d)}>Editar / encerrar</button></td><td className="max-w-[240px] break-words text-xs">{d.cm && <p>CM {d.cm}</p>}{d.pn && <p>PN {d.pn}</p>}{d.mpn && <p>MPN {d.mpn}</p>}{!d.cm && !d.pn && !d.mpn && 'Não informado'}</td><td className="min-w-[180px]"><p>{d.requisitante || 'Não informado'}</p><p className="font-semibold mt-1">{d.quantidade_atual || 'Quantidade a informar'}</p></td><td className="min-w-[150px]">{consultando ? "Consultando…" : <SaldoDemanda saldo={saldos[d.id]} compacto />}</td><td className="min-w-[210px]"><b>{FILTRO_ACOMPANHAMENTO[posicoes.get(d.id)!]}</b><p className="text-xs mt-1 text-surface-300">{ESTADOS[d.estado_demanda]}{d.entrega === 'PARCIAL' && ' · Entrega parcial'}</p><p className="text-xs mt-1 text-surface-300">Fonte: {d.situacao_fonte}</p><p className="text-xs mt-1">Prioridade: {PRIORIDADES[d.prioridade]}</p></td><td className="min-w-[190px]"><b>{VIGENCIAS[vigenciaEfetiva(d)]}</b>{vigenciaEfetiva(d) === 'SIM' && referenciasVigentes(d).map((p,i) => <p className="text-xs mt-2" key={i}>Pregão {p.pregao} · item {p.item}<br />Até {p.vigencia_final.split('-').reverse().join('/')}</p>)}</td><td className="min-w-[220px] max-w-[320px]">{d.estado_demanda === 'ATENDIDA' && <span className="inline-flex rounded-full px-3 py-1 text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">Encerrado</span>}<p className="text-xs mt-2">{d.proxima_acao}</p>{d.responsavel && <p className="text-xs mt-1">Responsável: {d.responsavel}</p>}</td></tr>)}</tbody></table></div>
  <div className="flex justify-between"><button className="btn-secondary" disabled={current <= 1} onClick={() => setPage(current - 1)}>Anterior</button><button className="btn-secondary" disabled={current >= max} onClick={() => setPage(current + 1)}>Próxima</button></div>
  {selected && <DemandaDetalhes key={selected.id} demanda={selected} saldo={saldos[selected.id]} all={rows} onClose={() => setSelected(null)} onSaved={d => { setRows(old => old.map(r => r.id === d.id ? d : r)); setSelected(d); recarregarEstoque() }} />}
  <p className="text-xs text-surface-300">Origem do levantamento: {texto(rows[0]?.dados_origem.data_referencia) || '12/11/2026'}. Fontes e candidatos permanecem nos detalhes de cada item.</p>
 </div>
}
