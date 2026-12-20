package com.casese.generator.model;

/**
 * Un endpoint a medida que el equipo aceptó en el chat con la IA.
 *
 * <p>No trae código: dice de qué tipo es y sobre qué entidad, atributo o
 * relación actúa, y el generador escribe la consulta. Los tipos son los de
 * {@code backend/src/assistant/endpoint-proposals.ts}: FILTER_BY_FIELD, RANGE,
 * BY_PARENT, COUNT y EXISTS.
 */
public record CustomEndpoint(String kind, String entity, String field, String parent) {}
