"""Approved Neo4j schema registry and idempotent bootstrap statements."""

from __future__ import annotations

APPROVED_LABELS = frozenset({"KnowledgeEntity", "Error", "Service", "Carrier", "Document", "Chunk", "RelationshipAssertion"})
APPROVED_RELATIONSHIPS = frozenset({"HAS_CHUNK", "MENTIONS", "SUBJECT", "OBJECT", "SUPPORTED_BY", "DOCUMENTED_IN"})
APPROVED_SEMANTIC_RELATIONSHIPS = frozenset({"DEPENDS_ON", "CONNECTS_TO", "CONTAINS", "GENERATES", "ASSOCIATED_WITH", "RESOLVES", "AFFECTS"})
VERIFICATION_STATUSES = frozenset({"unverified", "partially_verified", "verified"})

SCHEMA_STATEMENTS = (
    "CREATE CONSTRAINT knowledge_entity_id IF NOT EXISTS FOR (n:KnowledgeEntity) REQUIRE n.entity_id IS UNIQUE",
    "CREATE CONSTRAINT knowledge_document_id IF NOT EXISTS FOR (n:Document) REQUIRE n.document_id IS UNIQUE",
    "CREATE CONSTRAINT knowledge_chunk_id IF NOT EXISTS FOR (n:Chunk) REQUIRE n.chunk_id IS UNIQUE",
    "CREATE CONSTRAINT knowledge_assertion_id IF NOT EXISTS FOR (n:RelationshipAssertion) REQUIRE n.assertion_id IS UNIQUE",
    "CREATE INDEX knowledge_entity_type IF NOT EXISTS FOR (n:KnowledgeEntity) ON (n.entity_type)",
    "CREATE INDEX knowledge_entity_name IF NOT EXISTS FOR (n:KnowledgeEntity) ON (n.canonical_name)",
    "CREATE INDEX knowledge_document_scope IF NOT EXISTS FOR (n:Document) ON (n.access_scope)",
    "CREATE INDEX knowledge_chunk_document IF NOT EXISTS FOR (n:Chunk) ON (n.document_id)",
    "CREATE INDEX knowledge_assertion_status IF NOT EXISTS FOR (n:RelationshipAssertion) ON (n.verification_status)",
)


def validate_label(label: str) -> str:
    if label not in APPROVED_LABELS:
        raise ValueError(f"unsupported Neo4j label: {label}")
    return label


def validate_relationship_type(relationship_type: str) -> str:
    if relationship_type not in APPROVED_RELATIONSHIPS | APPROVED_SEMANTIC_RELATIONSHIPS:
        raise ValueError(f"unsupported Neo4j relationship type: {relationship_type}")
    return relationship_type


def validate_properties(properties: dict) -> dict:
    if not isinstance(properties, dict):
        raise ValueError("properties must be a dictionary")
    if any(not isinstance(key, str) or not key or "`" in key for key in properties):
        raise ValueError("property names must be non-empty safe strings")
    return properties
