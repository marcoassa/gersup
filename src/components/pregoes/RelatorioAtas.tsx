import {useState} from 'react'
import {AlertTriangle, ClipboardList, ChevronDown} from 'lucide-react'
import type {Pregao} from '@/types'
import {formatDate} from '@/lib/utils'

export default function RelatorioAtas({pregoes}:{pregoes:Pregao[]}) {
  const [busca,setBusca]=useState('')
  const [todos,setTodos]=useState(false)
  const dados=pregoes.filter(p=>p.relatorio_atas || p.erro_atas)
  if (!dados.length) return null
  const grupos=dados.map(p=>{
    const r=p.relatorio_atas
    const itens=p.itens ?? []
    const vinculadas=new Set(itens.map(i=>i.id_pncp_ata))
    const livres=(p.atas_pncp ?? []).filter(a=>!vinculadas.has(a.id))
    const avisos=[...(p.erro_atas ? ['Última tentativa falhou. '+p.erro_atas] : []),...(r?.avisos ?? [])]
    const resumo=livres.map(a=>'Ata '+a.numero+' • sem item vinculado, válida até '+formatDate(a.fim))
    const mudancas=r?.mudancas ?? []
    const linhas=[...avisos,...resumo,...(todos ? mudancas : [])].filter(t=>
      (p.numero_pregao+' '+t).toLowerCase().includes(busca.toLowerCase()))
    return {p,r,avisos,linhas,livres}
  })
  const total=grupos.filter(g=>g.avisos.length || g.livres.length).length
  const visiveis=grupos.filter(g=>g.linhas.length || (todos && !busca))
  return <details className="card mb-4 p-0 overflow-hidden group">
    <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer text-sm font-medium">
      {total ? <AlertTriangle className="text-amber-400" size={18}/> : <ClipboardList className="text-emerald-400" size={18}/>}
      Conferência de atas
      <span className="text-xs text-surface-300">{total ? total+' de '+dados.length+' com pendências' : 'Sem pendências'}</span>
      <ChevronDown size={17} className="ml-auto group-open:rotate-180"/>
    </summary>
    <div className="border-t border-surface-600/50 p-4">
      <div className="flex flex-wrap items-center gap-4 mb-3">
        <input className="input flex-1 min-w-48" type="search" aria-label="Filtrar conferência" placeholder="Buscar pregão, item ou motivo"
          value={busca} onChange={e=>setBusca(e.target.value)}/>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={todos}
          onChange={e=>setTodos(e.target.checked)}/>Incluir alterações e pregões sem pendências</label>
      </div>
      <div className="max-h-96 overflow-y-auto text-xs space-y-3">
        {!visiveis.length && <p>Nenhum registro para este filtro.</p>}
        {visiveis.map(({p,r,linhas})=><section key={p.id} className="rounded-lg border border-surface-600/50">
          <div className="flex flex-wrap gap-3 px-3 py-2 bg-surface-800 items-center">
            <strong className="text-primary-300">{p.numero_pregao}</strong>
            {r && <span>{r.conferidos} itens conferidos · {new Date(r.em).toLocaleString('pt-BR')}</span>}
            <span className="ml-auto">{p.atas_pncp?.length ?? 0} atas no PNCP</span>
          </div>
          {linhas.map((t,k)=><div key={k} className="px-3 py-2 border-t border-surface-700/50 break-words">
            {t}
          </div>)}
        </section>)}
      </div>
    </div>
  </details>
}
