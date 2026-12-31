import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preparar, situacaoAta, podeComprar, resumoAtas} from '../src/lib/sincronizacaoAtas.ts'
import {importarOuAtualizarPregaoPorPncp} from '../src/lib/comprasGovApi.ts'

const compra='00000000000000-1-000100/2025'
const cnpj='12345678000100'
const ata=(n:number,fim='2028-02-03')=>({
  numeroControlePncpAta:compra+'-'+String(n).padStart(6,'0'),numeroAtaRegistroPreco:n+'/2026',
  dataVigenciaInicial:'2026-02-03',dataVigenciaFinal:fim,codigoUnidadeGerenciadora:'160518',
  numeroCompra:'90038',anoCompra:2025
})
const cadastro=(n:number,a:number)=>({
  id:'id'+n, numero_item:n,numero_ata:a+'/2026',id_pncp_ata:ata(a).numeroControlePncpAta,
  fornecedor_cnpj:cnpj, data_vigencia_inicial:'2026-02-03',data_vigencia_final:'2027-02-03',
  valor_unitario:41.09,quantidade_licitada:25,quantidade_empenhada:3,saldo_empenho:22,status_pncp:'Homologado'
})
const item=(n:number)=>({numeroItem:n,descricao:'Material',situacaoCompraItemNome:'Homologado',valorUnitarioEstimado:91,quantidade:25})
const consulta=()=>({compra,lotes:[{ata:ata(24,'2027-02-03'),itens:[]},{ata:ata(26),itens:[]}],catalogo:[item(1)]})
const plano=(q=consulta(),itens=[cadastro(1,26)])=>preparar(q,itens as any,new Map(),false)

test('mantém preço, saldo e vínculo quando o módulo ARP não retorna itens numerados',()=>{
  const q=consulta()
  q.lotes[0].itens.push({numeroItem:null})
  const r=plano(q)
  assert.equal(r.linhas[0].numero_ata,'26/2026')
  assert.equal(r.linhas[0].data_vigencia_final,'2028-02-03')
  assert.equal(r.linhas[0].valor_unitario,undefined)
  assert.equal(r.linhas[0].saldo_empenho,undefined)
  assert.deepEqual(plano({...q,lotes:q.lotes.reverse()}).linhas,r.linhas)
})
test('não inventa vínculo quando a única ata cadastrada está associada a dois vencedores',()=>{
  const q=consulta()
  q.catalogo.push(item(2))
  const itens=[cadastro(1,24),{...cadastro(2,24),fornecedor_cnpj:'22222222000100'}]
  assert.equal(plano(q,itens).linhas.length,0)
  q.lotes[1].itens.push({numeroItem:1,numeroControlePncpAta:ata(26).numeroControlePncpAta,niFornecedor:cnpj})
  const r=plano(q,itens)
  assert.equal(r.linhas.length,1)
  assert.equal(r.linhas[0].numero_ata,'26/2026')
  assert.deepEqual(r.bloqueios.map(x=>x.numero_item),[2])
  assert.ok(r.avisos.some(x=>x.includes('zero itens')))
})
test('dados parciais, repetidos, inválidos ou de outra compra não sobrescrevem o cadastro',()=>{
  const q=consulta()
  assert.throws(()=>plano(q,[cadastro(2,24)]))
  assert.throws(()=>plano({...q,catalogo:[item(1),item(1)]}))
  assert.throws(()=>plano({...q,lotes:[{ata:ata(26,'2028-02-31'),itens:[]}]}))
  assert.throws(()=>plano({...q,compra:'outra'}))
  assert.equal(plano({...q,lotes:q.lotes.slice(0,1)}).linhas.length,0)
  assert.equal(plano({...q,lotes:[{ata:ata(26,'2026-12-31'),itens:[]}]}).linhas.length,0)
})
test('preço estimado nunca vira registrado e primeira ata nunca é herdada',()=>{
  const novo=()=>preparar(consulta(),[],new Map([[1,{cnpj,nome:'Teste',valor:41.09,quantidade:25}]]),true)
  assert.equal(novo().linhas[0].valor_unitario,41.09)
  assert.equal(novo().linhas[0].numero_ata,undefined)
  assert.equal(novo().linhas[0].saldo_empenho,0)
  assert.throws(()=>preparar(consulta(),[],new Map(),true))
})
test('atualização requer preço explicitamente reajustado e datado, saldo só diminui',()=>{
  const q=consulta()
  const linha={numeroItem:1,numeroControlePncpAta:ata(26).numeroControlePncpAta,niFornecedor:cnpj,
    quantidadeHomologadaVencedor:25,quantidadeEmpenhada:1,valorUnitario:999,valorUnitarioReajustado:45,dataReajuste:''}
  q.lotes[1].itens.push(linha)
  assert.equal(plano(q).linhas[0].saldo_empenho,undefined)
  assert.equal(plano(q).linhas[0].valor_unitario,undefined)
  linha.quantidadeEmpenhada=6
  linha.dataReajuste='2026-01-01'
  const r=plano(q)
  assert.equal(r.linhas[0].saldo_empenho,19)
  assert.equal(r.linhas[0].valor_unitario,45)
  linha.niFornecedor='12345678000199'
  assert.equal(plano(q).linhas.length,0)
})
test('validade individual até o último dia, status e saldo',()=>{
  const i=cadastro(1,24)
  assert.ok(podeComprar(i,'2027-02-03'))
  assert.ok(!podeComprar(i,'2027-02-04'))
  assert.ok(!podeComprar({...i,saldo_empenho:0},'2027-01-31'))
  assert.ok(!podeComprar({...i,status_pncp:'Cancelado'},'2027-01-31'))
  assert.equal(situacaoAta({...i,numero_ata:''},'2027-01-31'),'Sem ata')
  assert.equal(resumoAtas([i,i,{...cadastro(2,26),data_vigencia_final:'2028-02-03'}] as any,'2027-02-04').proxima,'2028-02-03')
})
test('queda do Compras.gov não troca ata nem preço pelo orçamento do edital',async t=>{
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    if (url.includes('/modulo-arp/')) throw new Error('Indisponível')
    if (url.includes('/atas?')) return Response.json({data:[24,26].map(n=>({
      numeroControlePNCP:ata(n).numeroControlePncpAta,numeroAtaRegistroPreco:n,anoAta:2026,
      dataVigenciaInicio:'2026-02-03', dataVigenciaFim:n===24?'2027-02-03':'2028-02-03'
    }))})
    if (url.includes('/itens?')) return Response.json([item(1)])
    return Response.json({numeroCompra:'90038',unidadeOrgao:{codigoUnidade:'160518'}})
  })
  t.mock.method(console,'warn',()=>{})
  const dados=await importarOuAtualizarPregaoPorPncp(compra)
  const res=preparar(dados,[cadastro(1,26)] as any,new Map(),false)
  assert.equal(res.linhas[0].numero_ata,'26/2026')
  assert.equal(res.linhas[0].valor_unitario,undefined)
  assert.equal(dados.pregao.numero_pregao,'90038/2025')
})

function ataComResultado() {
  const q=consulta()
  const linha={numeroItem:'00001',numeroControlePncpCompra:compra,numeroControlePncpAta:ata(26).numeroControlePncpAta,
    niFornecedor:cnpj,quantidadeHomologadaVencedor:25,quantidadeEmpenhada:3,valorUnitario:55}
  q.lotes[1].itens.push(linha)
  return {q,linha}
}
const ativo = {cnpj,nome:'Atual',valor:55,quantidade:25,cancelados:[{cnpj:'20000000000002',valor:41.09}]}
test('troca segue a quantidade do item corroborada pelo PNCP sem transferir empenhos',()=>{
  const {q,linha}=ataComResultado()
  Object.assign(linha,{quantidadeHomologadaItem:25,quantidadeHomologadaVencedor:30,quantidadeEmpenhada:0})
  const i={...cadastro(1,24),fornecedor_cnpj:ativo.cancelados[0].cnpj,quantidade_empenhada:0,saldo_empenho:25}
  const v=new Map([[1,ativo]])
  const plano=preparar(q,[i] as any,v,false)
  assert.equal(plano.bloqueios.length,0)
  assert.deepEqual(plano.linhas[0].confirmacao,{cnpj,valor:55,quantidade:25})
  assert.equal(plano.linhas[0].saldo_empenho,undefined)
  assert.equal(preparar(q,[{...i,quantidade_empenhada:8,saldo_empenho:17}] as any,v,false).linhas.length,0)
  assert.equal(preparar(q,[i] as any,new Map([[1,{...ativo,quantidade:28}]]),false).linhas.length,0)
})
test('importação e baixa usam a mesma quantidade oficial e não ampliam o saldo',()=>{
  const {q,linha}=ataComResultado()
  Object.assign(linha,{quantidadeHomologadaItem:25,quantidadeHomologadaVencedor:30,quantidadeEmpenhada:6})
  const v=new Map([[1,ativo]])
  const novo=preparar(q,[],v,true).linhas[0]
  assert.equal(novo.quantidade_licitada,25)
  assert.equal(novo.saldo_empenho,19)
  const i={...cadastro(1,26),valor_unitario:55}
  const atualizar=(resultado: Map<number,typeof ativo>)=>preparar(q,[i] as any,resultado,false).linhas[0]
  assert.equal(atualizar(v).saldo_empenho,19)
  assert.equal(atualizar(new Map()).saldo_empenho,undefined)
  const inconclusivo=new Map([[1,{...ativo,quantidade:28}]])
  assert.equal(atualizar(inconclusivo).saldo_empenho,undefined)
  assert.throws(()=>preparar(q,[],inconclusivo,true),/Importação incompleta/)
  Object.assign(linha,{quantidadeHomologadaItem:30,quantidadeHomologadaVencedor:25})
  assert.equal(atualizar(v).saldo_empenho,19)
})

test('cadastro parcial usa também o prazo da ata sem vínculo e distingue erro de lista vazia',()=>{
  const q=consulta()
  q.lotes[1].erro='Tempo excedido'
  const r=plano(q,[cadastro(1,24)])
  assert.equal(r.linhas[0].data_vigencia_final,'2027-02-03')
  assert.equal(r.atas.map(a=>a.fim).sort().pop(),'2028-02-03')
  assert.ok(r.avisos.some(a=>a.includes('Tempo excedido')))
  assert.ok(r.avisos.some(a=>a.includes('zero itens')))
})
test('resultado cancelado só é substituído por preço corroborado no PNCP e na ata',()=>{
  const {q}=ataComResultado()
  const i={...cadastro(1,26),numero_ata:'',id_pncp_ata:''}
  const r=preparar(q,[i] as any,new Map([[1,ativo]]),false)
  assert.equal(r.linhas[0].valor_unitario,55)
  assert.equal(r.linhas[0].saldo_empenho,undefined)
  assert.equal(r.linhas[0].correcao,true)
  assert.equal(r.linhas[0].numero_ata,'26/2026')
  const divergente=preparar(q,[i] as any,new Map([[1,{...ativo,valor:54}]]),false)
  assert.equal(divergente.linhas[0].valor_unitario,undefined)
  assert.equal(divergente.bloqueios.length,1)
  assert.ok(!podeComprar({...cadastro(1,26),bloqueio_ata:'Conferir'} as any,'2026-04-01'))
})
test('troca confirmada não transfere o consumo de fornecedor anterior',()=>{
  const {q}=ataComResultado()
  const i={...cadastro(1,24),fornecedor_cnpj:ativo.cancelados[0].cnpj}
  const vencedores=new Map([[1,ativo]])
  assert.equal(preparar(q,[i] as any,vencedores,false).linhas.length,0)
  const r=preparar(q,[{...i,quantidade_empenhada:0,saldo_empenho:25}] as any,vencedores,false)
  assert.equal(r.linhas[0].fornecedor_cnpj,cnpj)
  assert.equal(r.linhas[0].valor_unitario,55)
})
test('fracasso posterior bloqueia novas compras sem excluir o item nem zerar saldo',()=>{
  const q=consulta()
  q.catalogo[0].situacaoCompraItemNome='Fracassado'
  const r=plano(q)
  assert.equal(r.linhas[0].encerrar,true)
  assert.equal(r.linhas[0].id,'id1')
  assert.equal(r.linhas[0].saldo_empenho,undefined)
  assert.equal(r.linhas[0].valor_unitario,undefined)
})
test('item excluído da ata nunca reaproveita o vínculo anterior',()=>{
  const {q,linha}=ataComResultado()
  linha.itemExcluido=true
  const r=plano(q)
  assert.equal(r.linhas.length,0)
  assert.equal(r.bloqueios[0].numero_item,1)
})
test('recupera indisponibilidade transitória sem repetir consultas bem-sucedidas',async t=>{
  const chamadas:number[]=[]
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    if(url.includes('/modulo-arp/')){
      const ataId=Number(new URL(url).searchParams.get('numeroControlePncpAta')!.split('-').pop())
      chamadas.push(ataId)
      if(ataId===26 && chamadas.length===2) return new Response(null,{status:503})
      return Response.json({resultado:[{numeroItem:'00001'}],totalRegistros:1})
    }
    if(url.includes('/atas?')) return Response.json({data:[24,26].map(n=>({
      numeroControlePNCP:ata(n).numeroControlePncpAta,numeroAtaRegistroPreco:n,anoAta:2026,
      dataVigenciaInicio:'2026-02-03',dataVigenciaFim:'2028-02-03'
    }))})
    if(url.includes('/itens?')) return Response.json([item(1)])
    return Response.json({numeroCompra:'90038',unidadeOrgao:{codigoUnidade:'160518'}})
  })
  const dados=await importarOuAtualizarPregaoPorPncp(compra)
  assert.deepEqual(chamadas,[24,26,26])
  assert.ok(dados.lotes.every(l=>!l.erro && l.itens.length===1))
})

test('a correção de outros vínculos não libera o item pendente na consulta seguinte',()=>{
  const q=consulta()
  const pendente={...cadastro(1,24),bloqueio_ata:'CNPJ divergente'}
  const r=plano(q,[pendente])
  assert.equal(r.linhas.length,0)
  assert.equal(r.bloqueios[0].motivo,pendente.bloqueio_ata)
  q.lotes[0].itens.push({numeroItem:1,numeroControlePncpAta:ata(24).numeroControlePncpAta,niFornecedor:cnpj})
  const reparado=plano(q,[pendente])
  assert.equal(reparado.linhas.length,1)
  assert.equal(reparado.bloqueios.length,0)
})

test('HTTP 429 aguarda a janela do Compras.gov e repete só a ata que faltou',async t=>{
  const esperas:number[]=[]
  const chamadas:number[]=[]
  let agora = Date.now()
  t.mock.method(Date,'now',()=>agora)
  t.mock.method(globalThis,'setTimeout',(f:()=>void,ms:number)=>{
    esperas.push(ms)
    agora+=ms
    queueMicrotask(f)
  })
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    if(url.includes('/modulo-arp/')){
      const n=Number(new URL(url).searchParams.get('numeroControlePncpAta')!.split('-').pop())
      chamadas.push(n)
      if(n===26 && chamadas.length===2) return new Response(null,{status:429})
      return Response.json({resultado:[{numeroItem:'00001'}],totalRegistros:1})
    }
    if(url.includes('/atas?')) return Response.json({data:[24,26].map(n=>({
      numeroControlePNCP:ata(n).numeroControlePncpAta,numeroAtaRegistroPreco:n,anoAta:2026,
      dataVigenciaInicio:'2026-02-03',dataVigenciaFim:'2028-02-03'
    }))})
    if(url.includes('/itens?')) return Response.json([item(1)])
    return Response.json({numeroCompra:'90038',unidadeOrgao:{codigoUnidade:'160518'}})
  })
  const dados=await importarOuAtualizarPregaoPorPncp(compra)
  assert.deepEqual(chamadas,[24,26,26])
  assert.deepEqual(esperas,[60000])
  assert.ok(dados.lotes.every(l=>!l.erro && l.itens.length===1))
})

test('consulta completa substitui aviso transitório sem liberar item sem ata',()=>{
  const q=consulta()
  const i={...cadastro(1,24),numero_ata:'',id_pncp_ata:''}
  const falha=plano({...q,lotes:[{...q.lotes[0],erro:'HTTP 429'},q.lotes[1]]},[i])
  assert.match(falha.bloqueios[0].motivo,/incompleta/)
  const pendente={...i,bloqueio_ata:falha.bloqueios[0].motivo}
  const repeticao=plano(q,[pendente])
  assert.equal(repeticao.linhas.length,0)
  assert.match(repeticao.bloqueios[0].motivo,/sem vínculo confirmado/)
  assert.ok(!repeticao.avisos.some(a=>a.includes('incompleta')))
})
