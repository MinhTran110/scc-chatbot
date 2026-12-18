# Retrieval Specification — Initial Slice

`search_knowledge` currently performs bounded lexical retrieval over local chunks and returns the standard tool envelope with evidence and provenance. RRF is implemented as a fusion primitive for later lexical/vector/graph result sets.

Production follow-up:

1. Add PostgreSQL FTS and pgvector adapters.
2. Add Neo4j entity linking and bounded subgraph traversal.
3. Benchmark exact, lexical, semantic, graph and hybrid retrieval.
4. Add reranking, parent expansion and citation validation against a golden set.
