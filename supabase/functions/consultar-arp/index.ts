// Consulta pública de itens de ata. Não recebe URLs, não grava dados e não usa a chave de serviço.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers})
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', {headers})
  if (request.method !== 'POST') return reply({erro:'Método inválido'},405)
  const authorization = request.headers.get('authorization')
  if (!authorization) return reply({erro:'Sessão ausente'},401)
  const auth = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
    headers:{authorization, apikey:Deno.env.get('SUPABASE_ANON_KEY')!},
    signal:AbortSignal.timeout(8000), redirect:'error',
  })
  if (!auth.ok || !(await auth.json()).id) return reply({erro:'Sessão inválida'},401)
  const entrada = await request.json().catch(()=>null)
  const ids = entrada?.atas
  if (!Array.isArray(ids) || ids.length<1 || ids.length>5 ||
      ids.some(id=>typeof id !== 'string' || !/^\d{14}-\d-\d{1,9}\/\d{4}-\d{1,9}$/.test(id))) {
    return reply({erro:'Identificador de ata inválido'},400)
  }
  const resultados = await Promise.all(ids.map(async (id:string)=>{
    const itens: Record<string,unknown>[] = []
    try {
      for (let pagina=1; pagina<=20; pagina++) {
        const url = new URL('https://dadosabertos.compras.gov.br/modulo-arp/2.1_consultarARPItem_Id')
        url.search = new URLSearchParams({numeroControlePncpAta:id, pagina:String(pagina), tamanhoPagina:'500'}).toString()
        const res = await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(45000),redirect:'error'})
        if (res.status===204 && pagina===1) return {id,itens}
        if (!res.ok) throw new Error('Compras.gov HTTP '+res.status)
        const body = await res.json()
        const lista = body.resultado ?? body.data ?? body
        if (!Array.isArray(lista)) throw new Error('Formato de resposta inesperado')
        itens.push(...lista)
        if (!(Number(body.paginasRestantes)>0 || Number(body.totalPaginas)>pagina)) {
          if (body.totalRegistros!=null && Number(body.totalRegistros)!==itens.length) break
          return {id,itens}
        }
        if (!lista.length) break
      }
      return {id,erro:'Paginação incompleta'}
    } catch(e) {
      return {id,erro:e instanceof Error ? e.message.slice(0,140) : 'Consulta indisponível'}
    }
  }))
  return reply({resultados})
})
