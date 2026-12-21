from __future__ import annotations

import re

from .models import DocumentChunk, Entity, Relationship


ENTITY_PATTERNS = {
    "Error": re.compile(r"\b(?:[45]\d\d(?:_[A-Z]+)+|[A-Z][A-Z0-9]+_ERROR)\b"),
    "Service": re.compile(r"\b(?:[A-Za-z][\w-]*(?:service|server|api|worker))\b", re.I),
    "Carrier": re.compile(r"\b(?:VIETTEL|VNPT|MOBIFONE|FPT)\b", re.I),
}


def normalize_entity_name(entity_type: str, value: str) -> str:
    value = " ".join(value.strip().split())
    if entity_type in {"Error", "Carrier"}:
        return value.upper()
    return value.lower()


def extract_entities(chunk: DocumentChunk) -> list[Entity]:
    found: dict[tuple[str, str], Entity] = {}
    for entity_type, pattern in ENTITY_PATTERNS.items():
        for match in pattern.finditer(chunk.text):
            name = match.group(0).strip()
            canonical = normalize_entity_name(entity_type, name)
            entity_id = f"{entity_type.lower()}:{canonical}"
            previous = found.get((entity_type, canonical))
            source_ids = tuple(dict.fromkeys((*(previous.source_chunk_ids if previous else ()), chunk.chunk_id)))
            aliases = tuple(dict.fromkeys((*(previous.aliases if previous else ()), name)))
            found[(entity_type, canonical)] = Entity(entity_id, entity_type, canonical, aliases, source_ids)
    return list(found.values())


def extract_supported_relationships(chunk: DocumentChunk, entities: list[Entity]) -> list[Relationship]:
    """Extract only explicit, evidence-backed relationships from simple sentences.

    This deliberately does not infer arbitrary graph edges. Production extraction can
    replace this function after an evaluation set and provenance policy are approved.
    """
    relationships: list[Relationship] = []
    lower = chunk.text.lower()
    for subject in entities:
        for object_ in entities:
            if subject.entity_id == object_.entity_id:
                continue
            patterns = [
                ("depends_on", rf"{re.escape(subject.canonical_name.lower())}.{{0,80}}depends on.{{0,80}}{re.escape(object_.canonical_name.lower())}"),
                ("documented_in", rf"{re.escape(subject.canonical_name.lower())}.{{0,80}}documented in.{{0,80}}{re.escape(object_.canonical_name.lower())}"),
            ]
            for predicate, pattern in patterns:
                if re.search(pattern, lower, re.S):
                    relationships.append(Relationship(
                        relationship_id=f"{subject.entity_id}|{predicate}|{object_.entity_id}|{chunk.chunk_id}",
                        subject_id=subject.entity_id,
                        predicate=predicate.upper(),
                        object_id=object_.entity_id,
                        source_chunk_id=chunk.chunk_id,
                        evidence_text=chunk.text,
                        verification_status="unverified",
                    ))
    return relationships
