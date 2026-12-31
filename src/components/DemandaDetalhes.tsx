import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import SaldoDemanda from './SaldoDemanda'
import type { Saldo } from '@/lib/estoqueDemandas'
import { X, Save, Plus, AlertTriangle } from 'lucide-react'
import { buscarEstoque, detalheDemanda, opcoesCompra, salvarAtendimento, salvarDemanda } from '@/lib/demandas'
import { ACOMPANHAMENTO, FILTRO_ACOMPANHAMENTO, acompanhamento, classificarDemanda, ENTREGAS, type SituacaoAcompanhamento, ESTADOS, VIGENCIAS, PRIORIDADES, registros, safeLink, texto } from '@/lib/demandasModel'
import type { Atendimento, AtendimentoInput, Demanda, Historico, Registro } from '@/lib/demandasModel'

const message = (e: unknown) => e instanceof Error ? e.message : texto((e as Registro)?.message) || 'Não foi possível concluir a operação.'
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block text-sm space-y-1"><span>{label}</span>{children}</label> }
function Select({ label, value, options, onChange }: { label: string; value: string; options: Record<string, string>; onChange: (v: string) => void }) { return <Field label={label}><select className="input" value={value} onChange={e => onChange(e.target.value)}>{Object.entries(options).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field> }
function Fonte({ label, url }: { label: string; url: unknown }) { const href = safeLink(url); return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary-300 underline break-words">{label}</a> : <span>{label} <small className="text-surface-300">(referência local preservada)</small></span> }
function Table({ rows, columns }: { rows: Registro[]; columns: [string, string][] }) {
 return <div className="overflow-auto"><table className="table-base"><thead><tr>{columns.map(([k, label]) => <th key={k}>{label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{columns.map(([k]) => <td key={k} className="max-w-sm break-words">{texto(r[k]) || '—'}</td>)}</tr>)}</tbody></table></div>
}
function Section({ title, children }: { title: string; children: ReactNode }) { return <details className="border border-surface-600 rounded-lg p-4"><summary className="font-semibold cursor-pointer">{title}</summary><div className="pt-4 space-y-3">{children}</div></details> }

function Evidencias({ d }: { d: Demanda }) {
 const o = d.dados_origem
 const labels: [string, string][] = [['descricao', 'Descrição original'], ['requisitante', 'Requisitante original'], ['quantidade', 'Quantidade original'], ['cm', 'CM levantado'], ['cm_origem', 'Origem do CM'], ['cm_mtc', 'CM no MTC'], ['pn', 'PN original'], ['mpn', 'MPN original'], ['mpn_mtc', 'MPN MTC'], ['master', 'Master'], ['referencia_manual', 'Referência de manual'], ['fabricante', 'Fabricante'], ['catmat', 'CATMAT'], ['pregao', 'Pregão informado'], ['item', 'Item informado'], ['pedido', 'Pedido informado'], ['situacao_anotada', 'Anotação de conclusão'], ['observacoes', 'Observações originais'], ['embalagem_referencia', 'Embalagem de referência'], ['preco_fonte', 'Preço na fonte (não validado)'], ['valor_fonte', 'Valor na fonte (não validado)'], ['nd', 'ND'], ['si', 'SI']]
 return <div className="space-y-4">
  <p className="text-sm text-surface-300">Levantamento preservado como evidência de origem. Candidatos não são vínculos confirmados; saldo de pregão não é estoque. Saldos, preços e situações abaixo refletem a consulta de 12/11/2026, não uma atualização em tempo real.</p>
  <div className="space-y-2">{registros(o.fontes).map((f, i) => <p key={i} className="text-sm"><Fonte label={texto(f.titulo)} url={f.url} />{f.linha ? ` · linha ${texto(f.linha)}` : ''}</p>)}</div>
  <Section title="Dados e observações originais"><dl className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-3 text-sm">{labels.filter(([k]) => o[k]).map(([k, label]) => <div className="contents" key={k}><dt className="text-surface-300">{label}</dt><dd className="whitespace-pre-wrap break-words">{texto(o[k])}</dd></div>)}</dl></Section>
  {registros(o.referencias_mtc).length > 0 && <Section title="Referências técnicas MTC">{registros(o.referencias_mtc).map((r, i) => <div key={i}><strong>CM {texto(r.cm)}</strong><p className="text-sm whitespace-pre-wrap my-2">{texto(r.texto)}</p><Fonte label="Abrir referência MTC" url={r.url} /></div>)}</Section>}
  {registros(o.cadastro_candidatos).length > 0 && <Section title="PN / MPN do cadastro — candidatos"><Table rows={registros(o.cadastro_candidatos)} columns={[["cd_comp", "Componente"], ["cd_comp_master", "Master"], ["pn", "PN"], ["mpn", "MPN"], ["cm", "CM"], ["fabricante", "Fabricante"], ["nomenclatura", "Descrição"]]} /></Section>}
  {registros(o.estoque_candidatos).length > 0 && <Section title="Estoque histórico — confirmar disponibilidade"><Table rows={registros(o.estoque_candidatos)} columns={[["cd_comp", "Componente"], ["ambiente", "Ambiente"], ["estoque_lib", "Livre"], ["estoque_res", "Reservado"], ["estoque_total", "Total"], ["data_referencia", "Data de referência"]]} /></Section>}
  {(['pregoes_referenciados', 'pregoes_candidatos'] as const).map(key => registros(o[key]).length > 0 && <Section key={key} title={key === 'pregoes_referenciados' ? 'Pregões referenciados na fonte' : 'Pregões candidatos'}>{registros(o[key]).map((r, i) => <div key={i} className="border-b border-surface-600 pb-3"><p><b>{texto(r.pregao)} · item {texto(r.item)}</b> · {texto(r.status)} · saldo {texto(r.saldo)} {texto(r.unidade)}</p><p className="text-sm text-surface-300">Vigência: {texto(r.vigencia)}</p><p className="text-sm">{texto(r.especificacao || r.descricao)}</p></div>)}</Section>)}
  {(['itens_pedido_referenciado', 'compras_candidatas'] as const).map(key => registros(o[key]).length > 0 && <Section key={key} title={key === 'itens_pedido_referenciado' ? 'Itens candidatos no pedido citado' : 'Outras compras possivelmente relacionadas'}>{registros(o[key]).map((r, i) => <div key={i} className="border-b border-surface-600 pb-3"><b>Pedido #{texto(r.pedido).padStart(4, '0')} · {texto(r.pregao)} / item {texto(r.item)}</b><p className="text-sm">{texto(r.descricao)}</p><p className="text-sm">Quantidade no pedido: {texto(r.quantidade)} · {texto(r.status)}. Destinação a conferir.</p>{registros(r.empenhos).map((e, j) => <p key={j} className="text-sm mt-2"><Fonte label={`${texto(e.numero) || 'NE não identificada'} · NUP ${texto(e.nup) || 'não informado'}`} url={e.processo_url} /><br />{texto(e.ressalvas)}</p>)}</div>)}</Section>)}
 </div>
}

function FormAtendimento({ demandaId, existing, onSaved, onCancel }: { demandaId: string; existing?: Atendimento; onSaved: () => void; onCancel: () => void }) {
 const [a, setA] = useState<AtendimentoInput>(existing || { demanda_id: demandaId, tipo: 'COMPRA', item_pedido_id: null, estoque_id: null, quantidade_prevista: 0, quantidade_recebida: 0, quantidade_destinada: 0, unidade: '', data_recebimento: null, evidencia: '', observacoes: '', ativo: true })
 const [options, setOptions] = useState<Registro[]>([]), [search, setSearch] = useState(''), [stockCode, setStockCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
 useEffect(() => { if (a.tipo === 'COMPRA' && !existing) { let active = true; opcoesCompra().then(rows => { if (active) setOptions(rows) }).catch(e => { if (active) setError(message(e)) }); return () => { active = false } } }, [a.tipo, existing])
 const change = (key: keyof AtendimentoInput, value: unknown) => setA(old => ({ ...old, [key]: value }))
 async function save(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await salvarAtendimento(a, existing); onSaved() } catch (e) { setError(message(e)) } finally { setBusy(false) } }
 const filtered = options.filter(o => JSON.stringify(o).toLowerCase().includes(search.toLowerCase()))
 return <form onSubmit={save} className="card space-y-4">
  <h3>{existing ? 'Atualizar atendimento' : 'Confirmar vínculo de atendimento'}</h3>
  <p className="text-sm text-surface-300">Confirme referência, variante, quantidade destinada a esta demanda e conversão da embalagem. Este registro não altera o pedido nem baixa o estoque.</p>
  {error && <p role="alert" className="text-red-300">{error}</p>}
  {!existing && <><Select label="Origem" value={a.tipo} options={{ COMPRA: 'Item de pedido de compra', ESTOQUE: 'Estoque' }} onChange={v => { setA(old => ({ ...old, tipo: v as AtendimentoInput['tipo'], item_pedido_id: null, estoque_id: null })); setOptions([]); setSearch('') }} />
   {a.tipo === 'ESTOQUE' ? <div className="flex items-end gap-2"><Field label="Código de componente"><input className="input" value={stockCode} onChange={e => setStockCode(e.target.value)} /></Field><button type="button" className="btn-secondary" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { const rows = await buscarEstoque(stockCode); setOptions(rows); if (!rows.length) setError('Nenhum registro de estoque encontrado para este componente.') } catch (e) { setError(message(e)) } finally { setBusy(false) } }}>Buscar estoque</button></div> : <Field label="Filtrar itens do pedido"><input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Descrição, número do pedido ou pregão" /></Field>}
   <Field label="Registro a vincular"><select required className="input" value={a.tipo === 'COMPRA' ? a.item_pedido_id || '' : a.estoque_id || ''} onChange={e => change(a.tipo === 'COMPRA' ? 'item_pedido_id' : 'estoque_id', e.target.value)}><option value="">Selecione…</option>{filtered.map(o => <option key={texto(o.id)} value={texto(o.id)}>{a.tipo === 'COMPRA' ? `#${texto((o.pedidos_compra as Registro)?.numero).padStart(4, '0')} · ${texto(o.numero_pregao)} / ${texto(o.numero_item)} · ${texto(o.nomenclatura).slice(0,120)}` : `${texto(o.cd_comp)} · ${texto(o.ambiente)} · livre ${texto(o.estoque_lib)} · ref. ${texto(o.data_referencia)}`}</option>)}</select></Field></>}
  <div className="grid md:grid-cols-3 gap-3">{([['quantidade_prevista', 'Quantidade prevista'], ['quantidade_recebida', 'Quantidade recebida'], ['quantidade_destinada', 'Quantidade destinada ao requisitante']] as const).map(([key, label]) => <Field key={key} label={label}><input required type="number" min="0" step="any" className="input" value={a[key]} onChange={e => change(key, e.target.value === '' ? NaN : Number(e.target.value))} /></Field>)}</div>
  <div className="grid md:grid-cols-2 gap-3"><Field label="Unidade"><input required className="input" value={a.unidade} onChange={e => change('unidade', e.target.value)} placeholder="un, kit, ml…" /></Field><Field label="Data do recebimento"><input type="date" className="input" value={a.data_recebimento || ''} onChange={e => change('data_recebimento', e.target.value || null)} /></Field></div>
  <Field label="Evidência do recebimento"><textarea className="input" value={a.evidencia} onChange={e => change('evidencia', e.target.value)} placeholder="Documento, data, responsável ou referência de conferência" /></Field>
  <Field label="Observações / conversão da embalagem"><textarea className="input" value={a.observacoes} onChange={e => change('observacoes', e.target.value)} /></Field>
  {existing && <label className="flex gap-2 text-sm"><input type="checkbox" checked={a.ativo} onChange={e => change('ativo', e.target.checked)} />Vínculo ativo (desativação exige motivo nas observações)</label>}
  <div className="flex gap-2"><button className="btn-primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar atendimento'}</button><button type="button" disabled={busy} className="btn-secondary" onClick={onCancel}>Cancelar</button></div>
 </form>
}

export default function DemandaDetalhes({ demanda, saldo, all, onClose, onSaved }: { demanda: Demanda; saldo?: Saldo; all: Demanda[]; onClose: () => void; onSaved: (d: Demanda) => void }) {
 const dialog = useRef<HTMLDialogElement>(null)
 const [d, setD] = useState(demanda), [dirty, setDirty] = useState(false), [tab, setTab] = useState('dados'), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
 const [related, setRelated] = useState<{ atendimentos: Atendimento[]; historico: Historico[] }>({ atendimentos: [], historico: [] })
 const [loading, setLoading] = useState(true), [form, setForm] = useState<Atendimento | 'new' | null>(null)
 function close() { if (!busy && (!dirty && !form || window.confirm('Há uma edição em andamento. Fechar sem salvar?'))) onClose() }
 useEffect(() => { dialog.current?.showModal() }, [])
 useEffect(() => { let active = true; detalheDemanda(demanda.id).then(r => { if (active) setRelated(r) }).catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [demanda.id])
 async function reloadDetails() { try { setRelated(await detalheDemanda(d.id)) } catch (e) { setError(message(e)) } }
 const change = (key: keyof Demanda, value: unknown) => { setD(old => ({ ...old, [key]: value })); setDirty(true); setNotice('') }
 async function save(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { const saved = await salvarDemanda(d); setD(saved); setDirty(false); onSaved(saved); setNotice('Alterações salvas.'); await reloadDetails() } catch (e) { setError(message(e)) } finally { setBusy(false) } }
 function aplicarSituacao(alvo: SituacaoAcompanhamento) {
  if (alvo === 'RECEBIMENTO' && d.entrega === 'ENTREGUE') { setError('O recebimento já está registrado. Confira primeiro a entrega e sua evidência.'); return }
  if (alvo === 'DISTRIBUICAO' && d.entrega !== 'ENTREGUE' && d.evidencia_entrega.trim()) {
   setError('Atualize a entrega e a evidência da nova remessa antes de marcar distribuição.'); return
  }
  setD(classificarDemanda(d, alvo))
  setDirty(true)
  setError('')
  setNotice('Confira os campos antes de salvar. A classificação não altera pedidos nem movimenta o estoque.')
 }
 const discrepancia = d.estado_demanda === 'DISCREPANCIA_RECEBIMENTO'
 const exigeEvidencia = discrepancia || d.entrega !== 'A_VERIFICAR'
 const sameKey = all.filter(r => r.id !== d.id && d.dados_origem.chave_consulta && r.dados_origem.chave_consulta === d.dados_origem.chave_consulta)
 return <dialog ref={dialog} onCancel={e => { e.preventDefault(); close() }} className="bg-surface-900 text-white rounded-xl border border-surface-500 p-0 w-[min(1200px,96vw)] max-h-[94vh] backdrop:bg-black/70">
  <div className="sticky top-0 z-10 p-5 bg-surface-800 border-b border-surface-600 flex gap-4 items-start"><div className="flex-1 min-w-0"><p className="text-xs text-primary-300">{d.codigo} · {d.grupo}</p><h2 className="text-xl mt-1 break-words">{d.descricao}</h2><p className="text-sm mt-2">Fonte: {d.situacao_fonte} · Situação: {ESTADOS[d.estado_demanda]}</p></div><button aria-label="Fechar detalhes" className="btn-secondary" onClick={close} disabled={busy}><X size={18} /></button></div>
  <div className="p-5 space-y-5">
   <div className="flex gap-2 flex-wrap">{[['dados', 'Dados e acompanhamento'], ['fontes', 'Fontes e candidatos'], ['atendimentos', 'Atendimentos confirmados'], ['historico', 'Histórico']].map(([v, l]) => <button key={v} className={tab === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(v)}>{l}</button>)}</div>
   {error && <p role="alert" className="text-red-300 border border-red-700 p-3 rounded">{error}</p>}{notice && <p role="status" className="text-emerald-300">{notice}</p>}
   {tab === 'dados' && <form onSubmit={save} className="space-y-4">
    {(['pn','mpn','cm','descricao','estoque_master'] as const).some(k => (d[k] || '') !== (demanda[k] || ''))
     ? <p className="text-sm text-amber-300">Salve a identificação para atualizar a consulta de estoque.</p>
     : <SaldoDemanda saldo={saldo} />}
    <Field label="Código do componente para consultar a família (opcional)"><input className="input" value={d.estoque_master || ''} placeholder="Automático por referência. Informe o código para substituir o vínculo." onChange={e => change('estoque_master', e.target.value)} /></Field>
    {d.pendencias && <div className="bg-amber-950/30 border border-amber-700 rounded-lg p-4 text-sm"><AlertTriangle size={18} className="mb-2 text-amber-300" /><p className="whitespace-pre-wrap">{d.pendencias}</p></div>}
    <Field label="Descrição"><textarea required className="input" value={d.descricao} onChange={e => change('descricao', e.target.value)} /></Field>
    <div className="grid md:grid-cols-2 gap-4"><Field label="Requisitante / OM / oficina"><input className="input" value={d.requisitante} onChange={e => change('requisitante', e.target.value)} /></Field><Field label="Quantidade e unidade"><input className="input" value={d.quantidade_atual} onChange={e => change('quantidade_atual',e.target.value)} /></Field><Field label="Origem / grupo"><input className="input" value={d.grupo} onChange={e => change('grupo',e.target.value)} /></Field></div>
    <div className="grid md:grid-cols-3 gap-4">{(['cm','pn','mpn'] as const).map(key => <Field key={key} label={key.toUpperCase()}><input className="input" value={d[key]} onChange={e => change(key, e.target.value)} /></Field>)}</div>
    <p className="text-xs text-surface-300">Correções ficam no histórico. As referências originais permanecem em “Fontes e candidatos”. Não equiparar variantes automaticamente.</p>
    <div className="rounded-lg border border-surface-600 p-4 space-y-3">
     <p className="font-semibold">Acompanhamento · {FILTRO_ACOMPANHAMENTO[acompanhamento(d)]}</p>
     <Select label="Classificar como" value="" options={{'': 'Escolha uma situação para preencher o formulário', ...ACOMPANHAMENTO}} onChange={v => { if (v) aplicarSituacao(v as SituacaoAcompanhamento) }} />
     {discrepancia && <p role="status" className="text-sm text-amber-300">Descreva a ocorrência e identifique o lote ou documento. Mantenha o material em conferência até a solução. Depois, registre a solução e atualize a classificação.</p>}
     <p className="text-xs text-surface-300">Só indique homologação com processo identificado. Registre a referência nas observações. Para distribuição, informe a evidência da entrega. Para encerrar, justifique o atendimento.</p>
     <Select label="Entrega" value={d.entrega} options={ENTREGAS} onChange={v => change('entrega', v)} />
     {(exigeEvidencia || d.evidencia_entrega) && <Field label={discrepancia ? 'Evidência da discrepância no recebimento' : 'Evidência da entrega'}>
      <textarea className="input" value={d.evidencia_entrega} required={exigeEvidencia} onChange={e => change('evidencia_entrega', e.target.value)} />
     </Field>}
    </div>
    <Select label="Situação da demanda" value={d.estado_demanda} options={ESTADOS} onChange={v => change('estado_demanda', v)} />
    <p className="text-xs text-surface-300">Em aberto: pregão e recurso ainda não confirmados. Aguardando pregão: não há pregão para compra. Aguardando recurso: há pregão, falta recurso. Empenhado: aguarda entrega. Recebimento com discrepância: ocorrência pendente de solução. Parcialmente atendida: parte entregue. Atendida: atendimento integral e encerramento.</p>
    <Select label="Pregão em vigência" value={d.pregao_vigencia} options={VIGENCIAS} onChange={v => { setD(old => ({ ...old, pregao_vigencia: v as Demanda['pregao_vigencia'], pregoes_vigentes: v === 'SIM' && !old.pregoes_vigentes.length ? [{ pregao: '', item: '', vigencia_final: '' }] : old.pregoes_vigentes })); setDirty(true) }} />
    {d.pregao_vigencia === 'SIM' && <div className="space-y-3">{d.pregoes_vigentes.map((p,i) => <div key={i} className="grid md:grid-cols-4 gap-3 items-end">{([['pregao','Número do pregão'],['item','Item'],['vigencia_final','Vigência até']] as const).map(([k,l]) => <Field key={k} label={l}><input required className="input" type={k === 'vigencia_final' ? 'date' : 'text'} value={p[k]} onChange={e => change('pregoes_vigentes',d.pregoes_vigentes.map((r,j) => j === i ? {...r,[k]:e.target.value} : r))} /></Field>)}<button type="button" className="btn-secondary" onClick={() => change('pregoes_vigentes',d.pregoes_vigentes.filter((_,j) => j !== i))}>Remover referência</button></div>)}<button type="button" className="btn-secondary" onClick={() => change('pregoes_vigentes',[...d.pregoes_vigentes,{pregao:'',item:'',vigencia_final:''}])}>Adicionar pregão / item</button></div>}
    <div className="grid md:grid-cols-3 gap-4"><Select label="Prioridade" value={d.prioridade} options={PRIORIDADES} onChange={v => change('prioridade', v)} /><Field label="Data de necessidade"><input type="date" className="input" value={d.data_necessidade || ''} onChange={e => change('data_necessidade', e.target.value || null)} /></Field><Field label="Responsável pelo acompanhamento"><input className="input" value={d.responsavel} onChange={e => change('responsavel', e.target.value)} /></Field></div>
    <Field label="Próxima ação"><textarea className="input" value={d.proxima_acao} onChange={e => change('proxima_acao', e.target.value)} /></Field>
    <Field label="Pendências a resolver"><textarea className="input" rows={4} value={d.pendencias} onChange={e => change('pendencias', e.target.value)} /></Field>

    <Field label="Observações de acompanhamento"><textarea className="input" rows={3} value={d.observacoes} onChange={e => change('observacoes', e.target.value)} /></Field>
    <Field label="Justificativa / evidência do atendimento"><textarea className="input" value={d.justificativa} onChange={e => change('justificativa', e.target.value)} /></Field>
    <p className="text-sm text-surface-300">Atendida significa que o atendimento foi concluído. Informe a evidência no campo acima. As fontes originais permanecem preservadas; este registro não movimenta estoque nem altera os pedidos.</p>
    {d.estado_demanda !== 'ATENDIDA' && <button type="button" className="btn-secondary mr-3" onClick={() => { change('estado_demanda','ATENDIDA'); setNotice('Situação alterada para Atendida. Informe a evidência do atendimento integral e salve para encerrar.') }}>Marcar como atendida e encerrar</button>}
    <button className="btn-primary" disabled={busy || !dirty}><Save size={16} />{busy ? 'Salvando…' : 'Salvar alterações'}</button>
   </form>}
   {tab === 'fontes' && <><Evidencias d={d} />{sameKey.length > 0 && <Section title="Registros com a mesma chave — possíveis repetições"><p className="text-sm">Não somar quantidades nem consolidar sem conferir requisitante, aplicação, período e variante.</p><Table rows={sameKey.map(r => ({ codigo: r.codigo, grupo: r.grupo, descricao: r.descricao, requisitante: r.requisitante, quantidade: r.quantidade_original }))} columns={[["codigo", "Registro"], ["grupo", "Origem"], ["descricao", "Material"], ["requisitante", "Requisitante"], ["quantidade", "Quantidade"]]} /></Section>}</>}
   {tab === 'atendimentos' && <div className="space-y-4"><p className="text-sm">Os candidatos da importação não foram confirmados automaticamente. Registre apenas alocações conferidas. Quantidades de unidades diferentes não são somadas.</p>{loading ? <p>Carregando atendimentos…</p> : related.atendimentos.length === 0 ? <p className="text-surface-300">Nenhum vínculo confirmado.</p> : related.atendimentos.map(a => <div className="card space-y-2" key={a.id}><b>{a.tipo === 'COMPRA' ? 'Item de pedido' : 'Estoque'} · {a.ativo ? 'Ativo' : 'Desativado'}</b><p className="text-sm break-all">Referência: {a.tipo === 'COMPRA' ? `Pedido #${texto((a.item?.pedidos_compra as Registro)?.numero).padStart(4, '0')} · pregão ${texto(a.item?.numero_pregao)} · item ${texto(a.item?.numero_item)} · ${texto(a.item?.nomenclatura)}` : `CM ${texto(a.estoque?.cd_comp)} · ${texto(a.estoque?.ambiente)}`}</p><p>Prevista: {a.quantidade_prevista} · recebida: {a.quantidade_recebida} · destinada: {a.quantidade_destinada} {a.unidade}</p><p className="text-sm whitespace-pre-wrap">{a.evidencia} {a.observacoes}</p><button className="btn-secondary" disabled={!!form} onClick={() => setForm(a)}>Atualizar atendimento</button></div>)}
    {form ? <FormAtendimento demandaId={d.id} existing={form === 'new' ? undefined : form} onCancel={() => setForm(null)} onSaved={() => { setForm(null); setNotice('Atendimento salvo. Atualize a situação da demanda conforme a quantidade efetivamente atendida.'); void reloadDetails() }} /> : <button className="btn-primary" onClick={() => setForm('new')} disabled={loading}><Plus size={16} />Vincular compra ou estoque</button>}
   </div>}
   {tab === 'historico' && <div className="space-y-3"><p className="text-sm text-surface-300">Últimos 100 eventos. Registro de origem preservado; alterações não apagam o histórico.</p>{loading ? <p>Carregando histórico…</p> : related.historico.map(h => <Section key={h.id} title={`${new Date(h.ocorrido_em).toLocaleString('pt-BR')} · ${h.operacao.includes('atendimentos') ? 'Atendimento' : 'Demanda'} · ${h.antes ? 'Alteração' : 'Cadastro / importação'}`}><Table rows={Object.entries(h.depois).filter(([k,v]) => !['id','owner_id','versao','criado_em','atualizado_em','demanda_id'].includes(k) && (!h.antes || JSON.stringify(h.antes[k]) !== JSON.stringify(v))).map(([k,v]) => ({ campo: k.split('_').join(' '), antes: h.antes?.[k] ?? '—', depois: v }))} columns={[["campo", "Campo"], ["antes", "Antes"], ["depois", "Depois"]]} /></Section>)}</div>}
  </div>
 </dialog>
}
