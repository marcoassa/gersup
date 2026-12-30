import type { Consulta, Vencedor } from './sincronizacaoAtas'
import { limpar } from './sincronizacaoAtas'
const BASE = import.meta.env?.DEV ? '/api-compras' : 'https://dadosabertos.compras.gov.br'
const TAMANHO_PAGINA = 500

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
  numeroControlePncpAta?: string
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

/** VwArpEmpenhosItemDTO — retorno de /modulo-arp/4_consultarEmpenhosSaldoItem */
interface EmpenhoSaldoDTO {
  numeroItem: string | number
  unidade?: string
  tipo?: string
  quantidadeRegistrada?: number
  quantidadeEmpenhada: number
  saldoEmpenho: number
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

async function fetchJson<T>(url: string): Promise<T> {
  const resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(18000) })
  if (!resp.ok) {
    let detail = resp.statusText
    try { detail = await resp.text() } catch { /* noop */ }
    throw new Error(`HTTP ${resp.status} em ${url.substring(0, 100)}...: ${detail}`)
  }
  return resp.json() as Promise<T>
}

async function fetchAllPages<T>(buildUrl: (pagina: number) => string): Promise<T[]> {
  let pagina = 1
  const todos: T[] = []

  while (true) {
    const url = buildUrl(pagina)
    const raw = await fetchJson<unknown>(url)
    const items = extractResultado<T>(raw)
    todos.push(...items)

    const page = raw as ApiPage<T>
    if (toNum(page?.paginasRestantes) <= 0) break
    if (pagina>=100 || !items.length) throw new Error('Paginação ARP incompleta.')
    pagina++
  }

  return todos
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
  numeroCompraAdm: string = ''
): Promise<ArpDTO[]> {
  let pagina = 1
  const todas: any[] = []

  while (true) {
    const url = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${numero}/atas?pagina=${pagina}&tamanhoPagina=500`
    const raw = await fetchJson<any>(url)
    const items: any[] = Array.isArray(raw) ? raw : (raw?.data ?? raw?.resultado ?? [])
    todas.push(...items)

    const restantes = toNum(raw?.paginasRestantes ?? 0)
    if (restantes <= 0) {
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
    .filter((ata: any) => !ata.cancelado)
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
      const resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(18000) })
      if (!resp.ok) {
        if (resp.status === 404 && pagina === 1) return [] // Pode acontecer se não existir
        throw new Error(`Erro API PNCP HTTP ${resp.status}`)
      }
      const raw = await resp.json() as ApiPage<PncpItemDTO> | PncpItemDTO[] | any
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

// ─── Etapa 3: Buscar ARPs da UASG e filtrar pela compra ───────────────────────

/**
 * Busca ARPs da UASG dentro do ano da compra e retorna a(s) vinculada(s) ao ID PNCP informado.
 * O endpoint /modulo-arp/1_consultarARP aceita até 365 dias de janela.
 */
async function buscarArpsPorUasgEAno(
  uasg: string,
  ano: number
): Promise<ArpDTO[]> {
  const uasgEnc = encodeURIComponent(uasg)
  // Janela = o ano inteiro da compra (≤ 365 dias)
  const min = `${ano}-01-01`
  const max = `${ano}-12-31`

  try {
    return await fetchAllPages<ArpDTO>((pagina) =>
      `${BASE}/modulo-arp/1_consultarARP?codigoUnidadeGerenciadora=${uasgEnc}&dataVigenciaInicialMin=${min}&dataVigenciaInicialMax=${max}&pagina=${pagina}&tamanhoPagina=${TAMANHO_PAGINA}`
    )
  } catch (err) {
    // Tenta também com o ano seguinte (ata pode viger a partir do ano seguinte)
    console.warn(`[ComprasGov] Falha ao buscar ARPs do ano ${ano}, tentando ${ano + 1}:`, err)
    const min2 = `${ano + 1}-01-01`
    const max2 = `${ano + 1}-12-31`
    return fetchAllPages<ArpDTO>((pagina) =>
      `${BASE}/modulo-arp/1_consultarARP?codigoUnidadeGerenciadora=${uasgEnc}&dataVigenciaInicialMin=${min2}&dataVigenciaInicialMax=${max2}&pagina=${pagina}&tamanhoPagina=${TAMANHO_PAGINA}`
    )
  }
}

/**
 * Retorna TODAS as ATAs vinculadas a este ID PNCP de compra.
 * Uma compra SRP pode gerar múltiplas ATAs (uma por fornecedor vencedor).
 *
 * Estratégia 1 (primária): endpoint PNCP v1 /atas — direto, sem delay de sync.
 * Estratégia 2 (fallback): dadosabertos /modulo-arp/1_consultarARP por UASG+data.
 */
export async function buscarTodasArpsPorIdPncp(idPncpCompra: string): Promise<ArpDTO[]> {
  const parsed = parsePncpId(idPncpCompra)
  if (!parsed) return []

  // Busca os dados da contratação SEMPRE (PNCP direto), inclusive o numeroCompra
  // administrativo real (ex: "90016") que o órgão usa internamente.
  // Isso garante que o numero_pregao seja "90016/2026" e não "010695/2026".
  const contratacao = await buscarContratacao(idPncpCompra)
  const numeroCompraAdm = toStr(contratacao?.numeroCompra || '')
  const uasg = toStr(contratacao?.unidadeOrgaoCodigoUnidade) || ''
  const anoContratacao = toNum(contratacao?.anoCompraPncp) || parseInt(parsed.ano)

  // ── Estratégia 1: Endpoint PNCP /atas (mais rápido, sem delay de indexação) ──
  try {
    const atasDiretas = await buscarAtasViaPncpEndpoint(parsed.cnpj, parsed.ano, parsed.numero, parsed.raw, numeroCompraAdm)
    if (atasDiretas.length > 0) {
      console.info(`[ComprasGov] PNCP /atas: ${atasDiretas.length} ATA(s) encontrada(s) para ${idPncpCompra} (nº ${numeroCompraAdm || parsed.numero})`)
      return atasDiretas
    }
    return []
  } catch (err) {
    console.warn('[ComprasGov] PNCP /atas falhou, tentando fallback dadosabertos:', err)
  }

  // ── Estratégia 2 (fallback): busca por UASG + faixa de datas no dadosabertos ─
  if (!uasg) {
    throw new Error(
      'Não foi possível obter dados da contratação no PNCP (a API pode estar instável). ' +
      'Tente novamente em alguns minutos.'
    )
  }

  const anosParaBuscar = [anoContratacao, anoContratacao + 1]
  const todas: ArpDTO[] = []

  for (const a of anosParaBuscar) {
    try {
      const arps = await buscarArpsPorUasgEAno(uasg, a)
      const vinculadas = arps.filter(arp =>
        toStr(arp.numeroControlePncpCompra) === idPncpCompra
      )
      todas.push(...vinculadas)
    } catch (err) {
      console.warn(`[ComprasGov] Falha ao buscar ARPs do ano ${a}:`, err)
    }
  }

  // deduplicar por numeroControlePncpAta
  const vistas = new Set<string>()
  return todas.filter(a => {
    const chave = toStr(a.numeroControlePncpAta || a.numeroAtaRegistroPreco)
    if (vistas.has(chave)) return false
    vistas.add(chave)
    return true
  })
}

// Manter compatibilidade com chamadas existentes
export async function buscarArpPorIdPncp(idPncpCompra: string): Promise<ArpDTO | null> {
  const todas = await buscarTodasArpsPorIdPncp(idPncpCompra)
  return todas[0] ?? null
}

// ─── Etapa 3: Buscar itens da ARP ────────────────────────────────────────────

/**
 * Extrai o número puro da ata (sem o ano): "00359/2025" → "00359"
 * pois o endpoint 2_consultarARPItem pode exigir apenas o número
 */
function numAtaPuro(numeroAta: string): string {
  return numeroAta.split('/')[0]
}

export async function buscarItensArp(
  arp: ArpDTO
): Promise<ItemArpDTO[]> {
  const uasgEnc = encodeURIComponent(toStr(arp.codigoUnidadeGerenciadora))

  // Estratégia 1: usar o numeroControlePncpAta com endpoint 2.1
  if (arp.numeroControlePncpAta) {
    const ataEnc = encodeURIComponent(toStr(arp.numeroControlePncpAta))
    try {
      const itens = await fetchAllPages<ItemArpDTO>((pagina) =>
        `${BASE}/modulo-arp/2.1_consultarARPItem_Id?numeroControlePncpAta=${ataEnc}&pagina=${pagina}&tamanhoPagina=${TAMANHO_PAGINA}`
      )
      if (itens.length > 0) return itens
    } catch (err) {
      console.warn('[ComprasGov] 2.1_consultarARPItem_Id falhou:', err)
    }
  }

  // Estratégia 2: usar o numero da ata (puro, sem ano) + UASG
  const numeroPuro = numAtaPuro(toStr(arp.numeroAtaRegistroPreco))
  const numeroCompleto = toStr(arp.numeroAtaRegistroPreco)

  for (const numAta of [numeroPuro, numeroCompleto]) {
    const ataEnc = encodeURIComponent(numAta)
    try {
      const itens = await fetchAllPages<ItemArpDTO>((pagina) =>
        `${BASE}/modulo-arp/2_consultarARPItem?numeroAtaRegistroPreco=${ataEnc}&codigoUnidadeGerenciadora=${uasgEnc}&pagina=${pagina}&tamanhoPagina=${TAMANHO_PAGINA}`
      )
      if (itens.length > 0) return itens
    } catch (err) {
      console.warn(`[ComprasGov] 2_consultarARPItem com ata="${numAta}" falhou:`, err)
    }
  }

  return []
}

// ─── Etapa 4: Buscar empenhos e saldo ────────────────────────────────────────

interface EmpenhoConsolidado {
  unidade: string
  quantidadeLicitada: number
  quantidadeEmpenhada: number
  saldoRestante: number
}

export async function buscarEmpenhosSaldo(
  arp: ArpDTO
): Promise<Map<number, EmpenhoConsolidado>> {
  const uasgEnc = encodeURIComponent(toStr(arp.codigoUnidadeGerenciadora))
  const numeroPuro = numAtaPuro(toStr(arp.numeroAtaRegistroPreco))
  const numeroCompleto = toStr(arp.numeroAtaRegistroPreco)

  let todos: EmpenhoSaldoDTO[] = []

  for (const numAta of [numeroPuro, numeroCompleto]) {
    const ataEnc = encodeURIComponent(numAta)
    try {
      const result = await fetchAllPages<EmpenhoSaldoDTO>((pagina) =>
        `${BASE}/modulo-arp/4_consultarEmpenhosSaldoItem?numeroAta=${ataEnc}&unidadeGerenciadora=${uasgEnc}&pagina=${pagina}&tamanhoPagina=${TAMANHO_PAGINA}`
      )
      if (result.length > 0) { todos = result; break }
    } catch (err) {
      console.warn(`[ComprasGov] Empenhos com ata="${numAta}" falhou:`, err)
    }
  }

  // Consolidar por numeroItem (somar múltiplos registros do mesmo item)
  const mapa = new Map<number, EmpenhoConsolidado>()
  for (const r of todos) {
    if (!arp.numeroControlePncpAta || (r.numeroControlePncpAta ?? r.numeroControlePNCPAta) !== arp.numeroControlePncpAta || r.quantidadeEmpenhada == null) continue
    const num = toNum(r.numeroItem)
    const existing = mapa.get(num)
    if (existing) {
      existing.quantidadeEmpenhada += toNum(r.quantidadeEmpenhada)
      existing.saldoRestante += toNum(r.saldoEmpenho)
      existing.quantidadeLicitada += toNum(r.quantidadeRegistrada)
    } else {
      mapa.set(num, {
        unidade: toStr(r.unidade),
        quantidadeLicitada: toNum(r.quantidadeRegistrada),
        quantidadeEmpenhada: toNum(r.quantidadeEmpenhada),
        saldoRestante: toNum(r.saldoEmpenho),
      })
    }
  }
  return mapa
}

// A consulta não decide vigências nem substitui valores do cadastro.

export async function importarOuAtualizarPregaoPorPncp(idRaw: string): Promise<DadosPregaoPncp> {
  const p = parsePncpId(idRaw)
  if (!p) throw new Error('Identificador PNCP inválido.')
  const [atas, catalogo] = await Promise.all([
    buscarTodasArpsPorIdPncp(p.raw),
    buscarTodosItensPncp(p.cnpj,p.ano,p.numero)
  ])
  if (!atas.length || !catalogo.length) throw new Error('Consulta sem atas ou sem itens. Cadastro preservado.')
  const lotes: Consulta['lotes'] = []
  for (let i=0; i<atas.length; i+=4) {
    const grupo = await Promise.all(atas.slice(i,i+4).map(async ata => {
      const itens = await buscarItensArp(ata)
      if (itens.some(l => l.numeroItem && l.quantidadeEmpenhada == null)) {
        const saldos = await buscarEmpenhosSaldo(ata)
        for (const l of itens) {
          const s = saldos.get(Number(l.numeroItem))
          if (s && l.quantidadeEmpenhada == null && s.quantidadeLicitada === Number(l.quantidadeHomologadaVencedor ?? l.quantidadeHomologadaItem))
            l.quantidadeEmpenhada = s.quantidadeEmpenhada
        }
      }
      return {ata,itens}
    }))
    lotes.push(...grupo)
  }
  const a = atas[0]
  const numero = a.numeroCompra.split('/')[0]
  return {compra:p.raw, lotes, catalogo, pregao:{
    id_pncp_compra:p.raw,numero_pregao:numero+'/'+p.ano, objeto:a.objeto ?? '',
    uasg_gerenciadora:a.codigoUnidadeGerenciadora,numero_compra:numero, ano_compra:Number(p.ano),
    data_vigencia_final:atas.map(t=>t.dataVigenciaFinal.slice(0,10)).sort().reverse()[0],
    numero_ata:atas.map(t=>t.numeroAtaRegistroPreco).join(', ')
  }}
}

export async function buscarFornecedorVencedorItem(id: string, num: number): Promise<Vencedor | null> {
  const p = parsePncpId(id)
  if (!p) return null
  const url = 'https://pncp.gov.br/api/pncp/v1/orgaos/'+p.cnpj+'/compras/'+p.ano+'/'+p.numero+'/itens/'+num+'/resultados'
  const resultados = extractResultado<Record<string,unknown>>(await fetchJson(url))
    .filter(r => !r.dataCancelamento && !r.cancelado && !/cancel|revog|anulad/i.test(String(r.situacaoCompraItemResultadoNome)))
  if (resultados.length !== 1) return null
  const r = resultados[0]
  const doc = limpar(r.niFornecedor)
  if (doc.length!==14 || !r.nomeRazaoSocialFornecedor || (r.numeroItem && Number(r.numeroItem)!==num)) return null
  const cnpj = doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  return { nome: String(r.nomeRazaoSocialFornecedor), cnpj, valor: Number(r.valorUnitarioHomologado), quantidade: Number(r.quantidadeHomologada) }
}
