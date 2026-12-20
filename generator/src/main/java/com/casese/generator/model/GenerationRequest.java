package com.casese.generator.model;

import java.util.List;

/**
 * Lo que el backend NestJS escribe en el archivo de entrada del generador: el
 * diagrama que hay que traducir y las decisiones del proyecto de salida.
 */
public record GenerationRequest(
    String basePackage,
    String artifactId,
    UmlModel diagram,
    /** Los endpoints aceptados en el chat con la IA. */
    List<CustomEndpoint> endpoints,
    /** Los aceptados que ya no encajaban con el diagrama, para el informe. */
    List<String> skippedEndpoints) {

  public GenerationRequest {
    endpoints = endpoints == null ? List.of() : List.copyOf(endpoints);
    skippedEndpoints = skippedEndpoints == null ? List.of() : List.copyOf(skippedEndpoints);
  }

  /** Sin endpoints a medida: lo que se usaba antes de que existieran. */
  public GenerationRequest(String basePackage, String artifactId, UmlModel diagram) {
    this(basePackage, artifactId, diagram, List.of(), List.of());
  }

  private static final String DEFAULT_PACKAGE = "com.casetool.generated";
  private static final String DEFAULT_ARTIFACT = "backend-generado";

  public String packageOrDefault() {
    return basePackage == null || basePackage.isBlank() ? DEFAULT_PACKAGE : basePackage;
  }

  public String artifactOrDefault() {
    return artifactId == null || artifactId.isBlank() ? DEFAULT_ARTIFACT : artifactId;
  }
}
