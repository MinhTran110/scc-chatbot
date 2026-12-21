# Relationship and Retrieval Status

## Current baseline

- Lexical retrieval is live and provenance-bearing.
- Explicit error/carrier entity detection triggers bounded Neo4j entity, relationship and subgraph tools.
- Evidence is fused before the LiteLLM call.
- Vector/pgvector retrieval is not implemented.
- Semantic edges from the SCC pilot corpus are not populated because Phase 2 found zero direct relationship assertions.

## Source relationship audit

SCC source material supports typed technical relationships such as data lineage, schema relationships, event-time contracts and shadow-validation boundaries. It does not currently support causal edges such as carrier-causes-error or component-causes-incident without additional runbook/topology evidence.

## Next retrieval gate

Add reviewed relationship assertions with source chunk IDs, then compare lexical-only, graph-only and lexical+graph variants on the same golden questions before enabling semantic graph population.
