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
  assert.equal(r.avisos.length,1)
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
