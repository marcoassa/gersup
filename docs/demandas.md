# Demandas

Consulta centralizada com busca por descrição, requisitante, CM, PN, MPN e referências das fontes. Filtros de grupo, situação da fonte, acompanhamento, entrega e pendências. Detalhes editáveis, fontes originais preservadas, candidatos a compra/estoque e histórico de alterações.

## Importação inicial
263 registros do levantamento de 12/11/2026. Todos entram com revisão pendente, demanda a validar e entrega a verificar. A situação anotada na fonte permanece separada do acompanhamento atual. Registros semelhantes não são somados nem fundidos automaticamente. Dados privados são armazenados somente no banco autenticado; não fazem parte deste repositório.

## Confirmação
Recebimentos exigem evidência e data. Atendimento ou cancelamento exige justificativa. Vínculos com itens de pedidos ou estoque são explicitamente confirmados pelo usuário e registram quantidades prevista, recebida e destinada por unidade. Não alteram pedidos nem movimentam estoque automaticamente. A desativação mantém o histórico.

## Discrepância no recebimento

Diante de uma ocorrência documentada, selecione **Discrepância no recebimento, aguardando solução** e informe a evidência. O sistema preserva a entrega informada, a etapa de compra e as referências de ata. A ocorrência aparece no filtro de acompanhamento e na exportação. O registro por si só não bloqueia o lote fisicamente nem movimenta estoque. Ao resolver, documente o resultado e selecione a situação correspondente.

Aplique `database/demandas_acompanhamento.sql` e, depois, `database/demandas_discrepancia_recebimento.sql` em PostgreSQL 17 ou superior antes de implantar a interface. A segunda migração atualiza a expressão da coluna gerada e exige evidência para o novo estado.

## Banco e acesso
`database/demandas.sql` define tabelas, restrições, histórico e acesso por proprietário autenticado. O original importado é imutável na interface. Atualizações usam versão para evitar sobrescrita entre sessões. Não há acesso anônimo. O histórico não pode ser alterado pela interface.

## Validação
Build de produção, verificação de estilo e testes `tests/demandas.test.ts`. As regras de propriedade, evidência, concorrência e histórico também foram verificadas em transação revertida no banco.
