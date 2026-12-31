import type { Consulta, Vencedor, LoteAta } from './sincronizacaoAtas'
import { limpar } from './sincronizacaoAtas'
const BASE = import.meta.env?.DEV ? '/api-compras' : 'https://dadosabertos.compras.gov.br'

// ─── Tipos da API ─────────────────────────────────────────────────────────────

interface ApiPage<T> {
  resultado?: T[]
  data?: T[]
  totalRegistros?: number
  totalPaginas?: number
  paginasRestantes?: number
}

/** VwFtPNCPCompraDTO — retorno de /modulo-contratacoes/1.1_... */
interface ContratacaoPncpDTO {
  idCompra?: string
  numeroControlePNCP?: string
  anoCompraPncp?: number
  sequencialCompraPncp?: number
  unidadeOrgaoCodigoUnidade?: string
  unidadeOrgaoNomeUnidade?: string
  orgaoEntidadeCnpj?: string
  objetoCompra?: string
  srp?: boolean
  /** Número administrativo da compra no órgão (ex: "90016"), distinto do sequencial PNCP */
  numeroCompra?: string
  [key: string]: unknown
}

/** VwFtArpDTO — retorno de /modulo-arp/1_consultarARP ou pncp.gov.br/atas */
export interface ArpDTO {
  numeroAtaRegistroPreco: string
  codigoUnidadeGerenciadora: string
  nomeUnidadeGerenciadora?: string
  numeroCompra: string
  anoCompra: string | number
  dataVigenciaInicial: string
  dataVigenciaFinal: string
  statusAta?: string
  objeto?: string
  valorTotal?: number
  quantidadeItens?: number
  numeroControlePncpAta: string
  numeroControlePncpCompra?: string
  idCompra?: string
  /** Sequencial da ATA dentro da compra (disponível via endpoint PNCP /atas) */
  sequencialAta?: number
  [key: string]: unknown
}

/** VwFtArpItemDTO — retorno de /modulo-arp/2_consultarARPItem ou 2.1_ */
export interface ItemArpDTO {
  numeroItem: string | number
  descricaoItem: string
  unidade?: string
  unidadeMedida?: string
  valorUnitario: number
  quantidadeHomologadaItem?: number
  quantidadeHomologadaVencedor?: number
  quantidadeEmpenhada?: number
  dataVigenciaInicial?: string
  dataVigenciaFinal?: string
  [key: string]: unknown
}

export interface DadosPregaoPncp extends Consulta {
  pregao: {
    id_pncp_compra:string
    numero_pregao:string
    objeto:string
    uasg_gerenciadora:string
    numero_compra:string
    ano_compra:number
    canceladas:string[]
    data_vigencia_final:string
    numero_ata:string
  }
}
function toStr(v: unknown): string {
  return v == null ? '' : String(v).trim()
}

function toNum(v: unknown): number {
  const n = Number(v)
  return isNaN(n) ? 0 : n
}

function extractResultado<T>(raw: unknown): T[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw as T[]
  const obj = raw as Record<string, unknown>
  if (Array.isArray(obj.resultado)) return obj.resultado as T[]
  if (Array.isArray(obj.data)) return obj.data as T[]
  return []
}

export async function fetchJson<T>(url:string, tentativas=3): Promise<T> {
  for (let i=1; ; i++) {
    try {
      const resp = await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(45000)})
      if (resp.status===204) return [] as T
      if (!resp.ok) throw new Error('HTTP '+resp.status)
      return await resp.json() as T
    } catch(err) {
      if (i>=tentativas || /^HTTP 4(?!08|29)/.test((err as Error).message)) throw err
      await new Promise(resolve=>setTimeout(resolve,500*2**(i-1)))
    }
  }
}

// ─── Validação do ID PNCP ─────────────────────────────────────────────────────

export interface PncpIdParsed {
  raw: string
  cnpj: string
  sequencial: string
  numero: string
  ano: string
}

export function parsePncpId(id: string): PncpIdParsed | null {
  const clean = id.trim().replace(/\s/g, '')
  const m = clean.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/)
  if (!m) return null
  return { raw: clean, cnpj: m[1], sequencial: m[2], numero: m[3], ano: m[4] }
}

// ─── Etapa 1: Buscar contratação ──────────────────────────────────────────────

async function buscarContratacao(idPncpCompra: string): Promise<ContratacaoPncpDTO | null> {
  const parsed = parsePncpId(idPncpCompra)
  if (!parsed) return null
  
  // Utiliza a API de consulta do PNCP diretamente (suporta CORS, sem necessidade de proxy)
  const url = `https://pncp.gov.br/api/consulta/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.numero}`
  try {
    const raw = await fetchJson<any>(url)
    if (!raw || !raw.unidadeOrgao) return null
    
    // Mapear para o formato DTO que o resto do código espera
    return {
      idCompra: raw.idCompra,
      numeroControlePNCP: raw.numeroControlePNCP,
      anoCompraPncp: raw.anoCompra,
      sequencialCompraPncp: raw.sequencialCompra,
      unidadeOrgaoCodigoUnidade: raw.unidadeOrgao.codigoUnidade,
      unidadeOrgaoNomeUnidade: raw.unidadeOrgao.nomeUnidade,
      orgaoEntidadeCnpj: raw.orgaoEntidade?.cnpj,
      objetoCompra: raw.objetoCompra,
      srp: raw.srp,
      // Número administrativo interno do órgão (ex: "90016"), diferente do sequencial PNCP
      numeroCompra: toStr(raw.numeroCompra || ''),
    }
  } catch (err) {
    console.warn('[ComprasGov] Falha ao buscar contratação no PNCP:', err)
    return null
  }
}

// ─── Etapa 2a: Buscar ATAs diretamente via endpoint PNCP v1 /atas ─────────────

/**
 * Estratégia PRIMÁRIA para localizar ATAs vinculadas a uma compra.
 *
 * Usa o endpoint público pncp.gov.br/api/pncp/v1/orgaos/{cnpj}/compras/{ano}/{num}/atas
 * que retorna apenas as ATAs daquela compra, sem necessidade de busca por UASG+data.
 * É mais confiável pois não depende da sincronização do dadosabertos.compras.gov.br.
 */
async function buscarAtasViaPncpEndpoint(
  cnpj: string,
  ano: string,
  numero: string,
  idPncpCompraRaw: string,
  /** Número administrativo da compra no órgão (ex: "90016"). Se vazio, usa o sequencial PNCP. */
  numeroCompraAdm: string = '', canceladas:string[]=[]
): Promise<ArpDTO[]> {
  let pagina = 1
  const todas: any[] = []

  while (true) {
    const url = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${numero}/atas?pagina=${pagina}&tamanhoPagina=500`
    const raw = await fetchJson<any>(url)
    const items: any[] = Array.isArray(raw) ? raw : (raw?.data ?? raw?.resultado ?? [])
    todas.push(...items)

    const restantes = Math.max(toNum(raw?.paginasRestantes),toNum(raw?.totalPaginas)-pagina)
    if (restantes <= 0 && !(Array.isArray(raw) && items.length===500)) {
      if (raw.totalRegistros != null && todas.length !== Number(raw.totalRegistros)) throw new Error('Lista de atas incompleta.')
      break
    }
    if (!items.length || pagina>=100) throw new Error('Paginação de atas incompleta.')
    pagina++
  }

  if (todas.length === 0) return []

  // Usa o número administrativo real (ex: "90016") se disponível;
  // senão usa o sequencial PNCP (ex: "010695") como fallback.
  const numCompraFinal = numeroCompraAdm || numero

  return todas
    .filter((ata: any) => {
      if (!ata.cancelado && !ata.dataCancelamento) return true
      canceladas.push(toStr(ata.numeroControlePNCP ?? ata.numeroControlePncpAta))
      return false
    })
    .map((ata: any): ArpDTO => {
      // O campo numeroAtaRegistroPreco no PNCP vem sem o ano (ex: "00345").
      // Montamos "00345/2026" para manter compatibilidade com o dadosabertos.
      const numAtaBase = toStr(ata.numeroAtaRegistroPreco)
      const anoAta = ata.anoAta ?? parseInt(ano)
      const numeroAtaCompleto = numAtaBase.includes('/') ? numAtaBase : `${numAtaBase}/${anoAta}`

      return {
        numeroAtaRegistroPreco: numeroAtaCompleto,
        codigoUnidadeGerenciadora: toStr(ata.unidadeOrgao?.codigoUnidade ?? ata.codigoUnidade ?? ''),
        nomeUnidadeGerenciadora: toStr(ata.unidadeOrgao?.nomeUnidade ?? ata.nomeUnidade ?? ''),
        numeroCompra: numCompraFinal,
        anoCompra: Number(ano),
        dataVigenciaInicial: toStr(ata.dataVigenciaInicio ?? ata.dataVigenciaInicial ?? ''),
        dataVigenciaFinal: toStr(ata.dataVigenciaFim ?? ata.dataVigenciaFinal ?? ''),
        statusAta: 'Ata de Registro de Preços',
        objeto: toStr(ata.objetoCompra ?? ata.objeto ?? ''),
        valorTotal: toNum(ata.valorTotal ?? 0),
        numeroControlePncpAta: toStr(ata.numeroControlePNCP ?? ata.numeroControlePncpAta ?? ''),
        numeroControlePncpCompra: idPncpCompraRaw,
        idCompra: toStr(ata.idCompra ?? ''),
        sequencialAta: toNum(ata.sequencialAta ?? 0),
      }
    })
}

// ─── Etapa 2: Buscar ARPs da UASG e filtrar pela compra ───────────────────────

export interface PncpItemDTO {
  numeroItem: number
  descricao: string
  unidadeMedida?: string
  valorUnitarioEstimado?: number
  quantidade: number
  situacaoCompraItemNome?: string
}

async function buscarTodosItensPncp(cnpj: string, ano: string, sequencial: string): Promise<PncpItemDTO[]> {
  // O endpoint oficial do PNCP suporta paginação, mas geralmente os pregões têm até ~200 itens
  // e o tamanho padrão/máximo da página ajuda.
  const urlBase = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/itens?tamanhoPagina=500`
  
  let pagina = 1
  const todos: PncpItemDTO[] = []

  while (true) {
    try {
      const url = `${urlBase}&pagina=${pagina}`
      const raw = await fetchJson<any>(url)
      // A API do PNCP geralmente retorna a lista num array direto, ou num objeto paginado
      let items: PncpItemDTO[] = []
      
      if (Array.isArray(raw)) items = raw
      else if (raw && Array.isArray(raw.data)) items = raw.data
      else if (raw && Array.isArray(raw.resultado)) items = raw.resultado
      // Tratamento específico do PNCP: se for paginado, vem num wrapper
      else if (raw && typeof raw === 'object') {
        const possivelArray = Object.values(raw).find(v => Array.isArray(v))
        if (possivelArray) items = possivelArray as PncpItemDTO[]
      }

      if (items.length === 0) {
        if (raw?.paginasRestantes > 0 || (raw?.totalRegistros != null && Number(raw.totalRegistros)!==todos.length))
          throw new Error('Lista de itens incompleta.')
        break
      }
      todos.push(...items)

      // Se a página retornou menos itens que o maximo (500), já acabaram as páginas
      if (raw?.paginasRestantes != null ? raw.paginasRestantes <= 0 : items.length < 500) {
        if (raw?.totalRegistros != null && Number(raw.totalRegistros)!==todos.length) throw new Error('Lista de itens incompleta.')
        break
      }
      if (pagina >= 100 || (pagina > 1 && items[0].numeroItem === todos[0].numeroItem)) throw new Error('Paginação de itens inválida.')
      
      pagina++
    } catch (err) {
      throw new Error("Falha na página " + pagina + " de itens. " + (err as Error).message)
    }
  }

  return todos
}

// A lista de cabeçalhos só é aceita quando o PNCP termina a paginação.
// Uma janela parcial por UASG não substitui essa lista.
export async function buscarTodasArpsPorIdPncp(id:string,canceladas:string[]=[]):Promise<ArpDTO[]> {
  const p=parsePncpId(id)
  if (!p) return []
  const dados = await buscarContratacao(id)
  return buscarAtasViaPncpEndpoint(p.cnpj,p.ano,p.numero,p.raw,dados?.numeroCompra,canceladas)
}

// Não consultar por número de ata isolado. Ele se repete entre anos e unidades.
type RetornoAta = {id:string; itens?:ItemArpDTO[]; erro?:string}
async function viaServidor(ids:string[]): Promise<RetornoAta[]> {
  if (!import.meta.env?.PROD) return []
  const {supabase} = await import('./supabase')
  const {data,error} = await supabase.functions.invoke('consultar-arp',{body:{atas:ids}})
  if (error || !Array.isArray(data?.resultados)) throw new Error(error?.message || 'Resposta inválida do servidor')
  return data.resultados
}

export async function buscarItensArp(arp: ArpDTO): Promise<ItemArpDTO[]> {
  const id = encodeURIComponent(arp.numeroControlePncpAta)
  const raiz = BASE+'/modulo-arp/2.1_consultarARPItem_Id?numeroControlePncpAta='+id
  const todos:ItemArpDTO[] = []
  for (let pagina=1; pagina<=100; pagina++) {
    const raw = await fetchJson<ApiPage<ItemArpDTO>>(raiz+'&pagina='+pagina+'&tamanhoPagina=500',1)
    if (![raw,raw?.resultado,raw?.data].some(Array.isArray)) throw new Error('Resposta ARP inválida')
    const itens = extractResultado<ItemArpDTO>(raw)
    todos.push(...itens)
    if (!(Number(raw.paginasRestantes)>0 || Number(raw.totalPaginas)>pagina)) {
      if (raw.totalRegistros!=null && Number(raw.totalRegistros)!==todos.length) break
      return todos
    }
    if (!itens.length) break
  }
  throw new Error('Paginação de itens da ata incompleta')
}

// Espaçar os lotes, inclusive na passagem de um pregão ao seguinte.
// HTTP 429 pausa a consulta inteira. Não trocar de origem para contornar o limite.
let proximoLoteArp = 0
async function consultarGrupo(atas:ArpDTO[]):Promise<LoteAta[]> {
  const mapa = new Map<string,RetornoAta>()
  let pendentes = atas
  for (let tentativa=0; tentativa<3 && pendentes.length; tentativa++) {
    const limitado = pendentes.some(a=>/HTTP 429\b/.test(mapa.get(a.numeroControlePncpAta)?.erro ?? ''))
    const espera = Math.max(proximoLoteArp-Date.now(), limitado ? 60000*tentativa : 500*tentativa)
    if (espera>0) await new Promise(r=>setTimeout(r,espera))
    if (import.meta.env?.PROD) proximoLoteArp = Date.now()+5200
    // Em produção a consulta autenticada evita as limitações de origem do navegador.
    if (import.meta.env?.PROD && (tentativa!==1 || limitado)) {
      try {
        const retorno = await viaServidor(pendentes.map(a=>a.numeroControlePncpAta))
        for (const r of retorno) mapa.set(r.id,r)
      } catch(e) {
        for (const {numeroControlePncpAta:id} of pendentes) mapa.set(id,{id,erro:(e as Error).message})
      }
    } else {
      await Promise.all(pendentes.map(async ata=>{
        const id = ata.numeroControlePncpAta
        try { mapa.set(id,{id,itens:await buscarItensArp(ata)}) }
        catch(e) {mapa.set(id,{id,erro:(e as Error).message})}
      }))
    }
    if (pendentes.some(a=>/HTTP 429\b/.test(mapa.get(a.numeroControlePncpAta)?.erro ?? ''))) {
      proximoLoteArp = Date.now()+60000
    }
    pendentes=pendentes.filter(a=>{
      const r=mapa.get(a.numeroControlePncpAta)
      return r?.erro || !Array.isArray(r?.itens)
    })
  }
  return atas.map(ata=>{
    const r=mapa.get(ata.numeroControlePncpAta)
    if (!r || r.erro || !Array.isArray(r.itens)) return {ata,itens:[],erro:r?.erro||'Sem resposta do Compras.gov'}
    return {ata,itens:r.itens}
  })
}

// A consulta não decide vigências nem substitui valores do cadastro.

export async function importarOuAtualizarPregaoPorPncp(idRaw: string): Promise<DadosPregaoPncp> {
  const p = parsePncpId(idRaw)
  if (!p) throw new Error('Identificador PNCP inválido.')
  const canceladas:string[]=[]
  const [atas, catalogo] = await Promise.all([
    buscarTodasArpsPorIdPncp(p.raw,canceladas),
    buscarTodosItensPncp(p.cnpj,p.ano,p.numero)
  ])
  if (!atas.length || !catalogo.length) throw new Error('Consulta sem atas ou sem itens. Cadastro preservado.')
  const lotes: Consulta['lotes'] = []
  for (let i=0; i<atas.length; i+=5) {
    lotes.push(...await consultarGrupo(atas.slice(i,i+5)))
  }
  const a = atas[0]
  const numero = a.numeroCompra.split('/')[0]
  return {compra:p.raw, lotes, catalogo, pregao:{
    canceladas, id_pncp_compra:p.raw,numero_pregao:numero+'/'+p.ano, objeto:a.objeto ?? '',
    uasg_gerenciadora:a.codigoUnidadeGerenciadora,numero_compra:numero, ano_compra:Number(p.ano),
    data_vigencia_final:atas.map(t=>t.dataVigenciaFinal.slice(0,10)).sort().reverse()[0],
    numero_ata:atas.map(t=>t.numeroAtaRegistroPreco).join(', ')
  }}
}

export async function buscarFornecedorVencedorItem(id: string, num: number): Promise<Vencedor | null> {
  const p = parsePncpId(id)
  if (!p) return null
  const url = 'https://pncp.gov.br/api/pncp/v1/orgaos/'+p.cnpj+'/compras/'+p.ano+'/'+p.numero+'/itens/'+num+'/resultados'
  const todos = extractResultado<Record<string,unknown>>(await fetchJson(url))
  const cancelado = (r:Record<string,unknown>) => !!r.dataCancelamento || !!r.cancelado ||
    /cancel|revog|anulad|suspens/i.test(String(r.situacaoCompraItemResultadoNome))
  const resultados = todos.filter(r=>!cancelado(r))
  if (resultados.length !== 1) return null
  const r = resultados[0]
  const doc = limpar(r.niFornecedor)
  if (doc.length!==14 || !r.nomeRazaoSocialFornecedor || (r.numeroItem && Number(r.numeroItem)!==num)) return null
  const cnpj = doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  return { nome: String(r.nomeRazaoSocialFornecedor), cnpj, valor: Number(r.valorUnitarioHomologado), quantidade: Number(r.quantidadeHomologada),
    cancelados:todos.filter(cancelado).map(c=>({cnpj:limpar(c.niFornecedor),valor:Number(c.valorUnitarioHomologado)})) }
}
