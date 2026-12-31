import { saldosCsv, correspondeSaldo, type Saldo } from '../src/lib/estoqueDemandas'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ESTADOS, vigenciaEfetiva, buscaDemanda, camposEditaveis, safeLink, validarAtendimento, validarDemanda } from '../src/lib/demandasModel'
import type { Demanda, AtendimentoInput } from '../src/lib/demandasModel'

const demanda = { id: 'example', codigo: 'DEM-0001', descricao: 'Material de revisão', requisitante: 'Oficina', quantidade_original: '1 kit', cm: '123', pn: '', mpn: '', grupo: 'Exemplo', situacao_fonte: 'Concluído segundo anotação', estado_demanda: 'ABERTA', quantidade_atual: '1 kit', pregao_vigencia: 'A_VERIFICAR', pregoes_vigentes: [], etapa_compra: 'A_VERIFICAR', entrega: 'A_VERIFICAR', evidencia_entrega: '', prioridade: 'A_DEFINIR', data_necessidade: null, responsavel: '', proxima_acao: '', observacoes: '', pendencias: '', revisao: 'PENDENTE', justificativa: '', dados_origem: { termos_busca_pedidos: '#0016', compras_candidatas: [{ empenhos: [{ numero: '2026NE001234' }] }] }, versao: 1, atualizado_em: '' } satisfies Demanda
test('conclusão anotada não altera entrega e referências são pesquisáveis', () => {
 assert.equal(validarDemanda(demanda), null)
 assert.equal(camposEditaveis(demanda).entrega, 'A_VERIFICAR')
 assert.ok(buscaDemanda(demanda, 'REVISAO'))
 assert.ok(buscaDemanda(demanda, '#0016'))
 assert.ok(buscaDemanda(demanda, '2026NE001234'))
 assert.ok(!buscaDemanda(demanda, 'ausente'))
})
test('edição preserva dados de origem, propriedade e versão', () => {
 const allowed = camposEditaveis(demanda)
 for (const key of ['dados_origem','owner_id','codigo','situacao_fonte','quantidade_original','versao']) assert.ok(!(key in allowed))
})
test('confirmação de entrega e encerramento exigem evidência', () => {
 assert.match(validarDemanda({ ...demanda, entrega: 'ENTREGUE' })!, /evidência/)
 assert.match(validarDemanda({ ...demanda, entrega: 'NAO_ENTREGUE' })!, /evidência/)
 assert.match(validarDemanda({ ...demanda, estado_demanda: 'ATENDIDA' })!, /evidência/)
 const edicao = { ...demanda, revisao: 'VALIDADA' as const, pendencias: 'CM divergente' }
 assert.equal(validarDemanda(edicao),null)
 assert.equal(camposEditaveis(edicao).revisao,'PENDENTE')
 assert.equal(camposEditaveis(edicao).pendencias, 'CM divergente')
})
const a: AtendimentoInput = { demanda_id: 'example', tipo: 'COMPRA', item_pedido_id: 'item', estoque_id: null, quantidade_prevista: 10, quantidade_recebida: 0, quantidade_destinada: 0, unidade: 'un', data_recebimento: null, evidencia: '', observacoes: '', ativo: true }
test('atendimento parcial valida origem, quantidades e evidências', () => {
 assert.equal(validarAtendimento(a), null)
 assert.ok(validarAtendimento({ ...a, quantidade_recebida: 11 }))
 assert.ok(validarAtendimento({ ...a, quantidade_destinada: 1 }))
 assert.ok(validarAtendimento({ ...a, quantidade_prevista: NaN }))
 assert.ok(validarAtendimento({ ...a, estoque_id: 'estoque' }))
 assert.ok(validarAtendimento({ ...a, quantidade_recebida: 1 }))
 assert.equal(validarAtendimento({ ...a, quantidade_recebida: 3, quantidade_destinada: 2, evidencia: 'Conferência', data_recebimento: '2026-11-12' }), null)
 assert.ok(validarAtendimento({ ...a, ativo: false }))
})
test('fontes rejeitam URLs executáveis e referências locais', () => {
 assert.equal(safeLink('javascript:alert(1)'), undefined)
 assert.equal(safeLink('file:///C:/private.pdf'), undefined)
 assert.equal(safeLink('https://drive.google.com/file/d/example/view'), 'https://drive.google.com/file/d/example/view')
})

test('sete situações e vigência expirada deixam de indicar pregão disponível', () => {
 assert.equal(Object.keys(ESTADOS).length, 7)
 const d: Demanda = { ...demanda, pregao_vigencia: 'SIM', pregoes_vigentes: [{ pregao: '90001/2026', item: '1', vigencia_final: '2027-01-01' }] }
 assert.equal(vigenciaEfetiva(d, '2027-01-01'), 'SIM')
 assert.equal(vigenciaEfetiva(d, '2027-01-02'), 'NAO')
 assert.ok(validarDemanda({ ...d, pregoes_vigentes: [] }))
 assert.ok(validarDemanda({ ...d, pregoes_vigentes: [{ pregao: '', item: '1', vigencia_final: '2099-01-01' }] }))
 assert.ok(validarDemanda({ ...demanda, estado_demanda: 'PARCIALMENTE_ATENDIDA' }))
 assert.equal(validarDemanda({ ...demanda, estado_demanda: 'ATENDIDA', justificativa: 'Entrega integral conferida' }), null)
 assert.equal(camposEditaveis({ ...demanda, quantidade_atual: '2 kits' }).quantidade_atual, '2 kits')
})


test('saldos por referência respeitam variante, ambiente, reserva e unidade', () => {
 const linha = { BS_LOCAL:'CAVEX', CD_COMPONENTE_FK:'12', MPN_FAMILIA:'10', MPN:'DHS211-311.14', PN:'DHS211-311.14', UQ_FK:'MR', QTD_LIB:'1,5', QTD_RSV:'2' }
 const d = {...demanda, pn:'DHS 211-311.14'}
 const [saldo, outro] = saldosCsv([linha,linha,{...linha, UQ_FK:'RO'}, {...linha, BS_LOCAL:'OUTRO'}], [d,{...d,id:'2',pn:'DHS211-311.44'}], '2026-12-14')
 assert.equal(saldo.itens.length,2)
 assert.equal(saldo.itens[0].estoque_lib,3)
 assert.equal(saldo.itens[0].estoque_res,4)
 assert.equal(saldo.itens[0].estoque_total,7)
 assert.equal(outro.itens.length,0)
 assert.equal(d.estado_demanda,'ABERTA')
})
test('sem consulta não vira saldo zerado e situação incerta tem filtro próprio', () => {
 const saldo: Saldo = {demanda_id:'example',data_referencia:null,situacao:'CONFERIR', familias:[]}
 assert.equal(correspondeSaldo(undefined,'SEM'),false)
 assert.equal(correspondeSaldo(saldo,'COM'),false)
 assert.equal(correspondeSaldo(saldo,'CONFERIR'),true)
 assert.equal(correspondeSaldo({...saldo,situacao:'SEM'},'SEM'),true)
 assert.equal(correspondeSaldo({...saldo,situacao:'COM'},'COM'),true)
 assert.equal(correspondeSaldo(undefined,''),true)
})

import { ACOMPANHAMENTO, acompanhamento, classificarDemanda, type SituacaoAcompanhamento } from '../src/lib/demandasModel'

test('sete situações são derivadas sem salvar campos gerados', () => {
 const original = { ...demanda, pregoes_vigentes: [{ pregao: '1/2026', item:'1', vigencia_final:'2027-01-31' }] }
 for (const k of Object.keys(ACOMPANHAMENTO) as SituacaoAcompanhamento[]) {
  const d = classificarDemanda(original, k)
  assert.equal(acompanhamento(d,'2027-01-30'),k)
  assert.equal('situacao_acompanhamento' in camposEditaveis(d),false)
  assert.deepEqual(d.pregoes_vigentes,original.pregoes_vigentes)
 }
 assert.equal(acompanhamento(original),'PENDENTE')
})
test('falta de via não implica homologação em curso e entrega exige comprovação', () => {
 assert.equal(acompanhamento({...demanda, estado_demanda:'AGUARDANDO_PREGAO', pregao_vigencia:'NAO'}),'PENDENTE')
 assert.ok(validarDemanda(classificarDemanda(demanda,'DISTRIBUICAO')))
 assert.ok(validarDemanda(classificarDemanda(demanda,'ENCERRADA')))
 assert.ok(validarDemanda(classificarDemanda(demanda,'RECURSO')))
 const d = classificarDemanda({...demanda, entrega:'PARCIAL', evidencia_entrega:'NF inicial'},'RECEBIMENTO')
 assert.equal(d.entrega,'PARCIAL')
 assert.equal(acompanhamento(d),'RECEBIMENTO')
})
test('vencimento exige nova conferência sem inventar outra via', () => {
 const d = classificarDemanda({...demanda, estado_demanda:'PARCIALMENTE_ATENDIDA', entrega:'PARCIAL', pregoes_vigentes:[{pregao:'1',item:'1',vigencia_final:'2027-01-01'}]},'RECURSO')
 assert.equal(d.estado_demanda,'PARCIALMENTE_ATENDIDA')
 assert.equal(acompanhamento(d,'2027-01-01'),'RECURSO')
 assert.equal(acompanhamento(d,'2027-01-02'),'PENDENTE')
})

test('discrepância exige evidência e mantém entrega, etapa e vínculo da ata', () => {
 const original: Demanda = { ...demanda, etapa_compra: 'EMPENHADO', pregao_vigencia: 'SIM',
  pregoes_vigentes: [{ pregao: '1/2026', item: '2', vigencia_final: '2099-01-31' }] }
 assert.equal(acompanhamento(original), 'PENDENTE')
 const d = classificarDemanda(original, 'DISCREPANCIA')
 assert.equal(acompanhamento(d), 'DISCREPANCIA')
 assert.deepEqual(d, { ...original, estado_demanda: 'DISCREPANCIA_RECEBIMENTO' })
 assert.match(validarDemanda({ ...d, evidencia_entrega: '  ' })!, /discrepância/)
 assert.equal(validarDemanda({ ...d, evidencia_entrega: 'Lote recebido com avaria.' }), null)
 assert.equal(camposEditaveis(d).estado_demanda, 'DISCREPANCIA_RECEBIMENTO')
})
test('a ocorrência explícita prevalece sobre entrega e vigência até reclassificação', () => {
 const d = classificarDemanda({ ...demanda, entrega: 'ENTREGUE', etapa_compra: 'EMPENHADO',
  evidencia_entrega: 'Lote recebido sob conferência.', pregao_vigencia: 'NAO' }, 'DISCREPANCIA')
 assert.equal(acompanhamento(d), 'DISCREPANCIA')
 assert.equal(d.entrega, 'ENTREGUE')
 assert.equal(acompanhamento(classificarDemanda(d, 'DISTRIBUICAO')), 'DISTRIBUICAO')
 assert.equal(acompanhamento(classificarDemanda(d, 'ENCERRADA')), 'ENCERRADA')
 assert.equal(acompanhamento({ ...d, entrega: 'PARCIAL' }), 'DISCREPANCIA')
 assert.equal(acompanhamento({ ...d, estado_demanda: 'ABERTA', entrega: 'A_VERIFICAR' }), 'PENDENTE')
})
