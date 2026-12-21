# SCC Phase 2 — Validation and Aura Collision Preflight

**Status:** VALIDATION_COMPLETE_POPULATION_BLOCKED  
**Namespace:** `scc-operational-pilot`  
**Neo4j writes:** none

## Entity decisions

### Verified candidates

- `error:408_REQUEST_TIMEOUT`
- `error:429_TOO_MANY_REQUESTS`
- `error:500_SERVER_ERROR`
- `error:503_CONGESTION`
- `error:504_GATEWAY_TIMEOUT`

Each is explicitly present in the SQL technical failure mapping and retains its source chunk ID. “Verified” here means source-verified as a canonical code candidate, not owner-approved operational error-catalog truth.

### Rejected

- `error:CARRIER_ERROR`: rejected as a likely extractor false positive; no canonical result-code evidence in the pilot source set.

### Pending

- `carrier:VIETTEL`: pending carrier-catalog confirmation because its evidence is a SQL default/field context rather than an approved carrier registry.

## Relationship decisions

No relationship is eligible. The 10 pilot documents contain no explicit subject–predicate–object relationship assertion meeting the current evidence policy. Co-occurrence, SQL proximity and shared metric grouping were not converted into graph edges.

## Provenance validation

Passed for the candidate records:

- source chunk IDs;
- source commit;
- manifest SHA-256;
- content hash;
- isolated corpus namespace.

## Aura collision preflight

Read-only Query API preflight found no existing IDs under the Knowledge Graph labels checked:

- `KnowledgeEntity`: 0 IDs;
- `Document`: 0 IDs;
- `Chunk`: 0 IDs;
- `RelationshipAssertion`: 0 IDs.

Collision count: `0`. No writes were performed. Existing SCC processing/topology graph data was not changed.

## Population decision

Five error-code entity candidates are technically eligible for a future controlled population, subject to a final owner/namespace approval. `carrier:VIETTEL` remains pending and `error:CARRIER_ERROR` is rejected. No relationship is eligible.

This report does not authorize population; it is a preflight result. A separate execution approval is required before writing the five verified candidates to Aura.
