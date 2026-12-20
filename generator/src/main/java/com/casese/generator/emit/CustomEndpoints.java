package com.casese.generator.emit;

import com.casese.generator.java.JavaTypes;
import com.casese.generator.java.Names;
import com.casese.generator.model.CustomEndpoint;
import com.casese.generator.model.UmlAttribute;
import com.casese.generator.plan.Blueprint;
import com.casese.generator.plan.EntityPlan;
import com.casese.generator.plan.Link;
import com.squareup.javapoet.AnnotationSpec;
import com.squareup.javapoet.ClassName;
import com.squareup.javapoet.MethodSpec;
import com.squareup.javapoet.ParameterSpec;
import com.squareup.javapoet.ParameterizedTypeName;
import com.squareup.javapoet.TypeName;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.lang.model.element.Modifier;

/**
 * Los endpoints a medida que el equipo aceptó en el chat con la IA.
 *
 * <p>Cada uno es una consulta de lectura sobre una entidad y se escribe en sus
 * tres capas, igual que el CRUD: un método con {@code @Query} en el
 * repositorio, uno transaccional de sólo lectura en el servicio y uno con
 * {@code @GetMapping} en el controlador. Las rutas y los nombres de método son
 * los mismos que enseña el chat ({@code endpoint-proposals.ts}).
 *
 * <p>Se vuelven a comprobar aquí contra el plan: el que no encaje —una
 * entidad sin CRUD, un atributo que no es columna, una relación sin clave
 * foránea— no se escribe y queda anotado en el informe, en lugar de dejar un
 * proyecto que no compila.
 */
final class CustomEndpoints {

  static final ClassName QUERY = ClassName.get("org.springframework.data.jpa.repository", "Query");
  static final ClassName PARAM = ClassName.get("org.springframework.data.repository.query", "Param");
  static final ClassName REQUEST_PARAM =
      ClassName.get("org.springframework.web.bind.annotation", "RequestParam");
  static final ClassName DATE_TIME_FORMAT =
      ClassName.get("org.springframework.format.annotation", "DateTimeFormat");

  private static final Set<String> ORDERED =
      Set.of("Integer", "Long", "Double", "Float", "BigDecimal", "LocalDate", "LocalDateTime", "Date", "DateTime");

  /** Un endpoint aceptado y ya resuelto contra el plan. */
  record Resolved(
      String kind,
      EntityPlan plan,
      UmlAttribute attribute,
      Link link,
      /** La ruta relativa a la del controlador: «/por-placa». */
      String relativePath,
      String methodName) {

    String path() {
      return Names.restPath(plan.name()) + relativePath;
    }
  }

  private final Blueprint blueprint;
  private final Map<String, List<Resolved>> byEntity = new LinkedHashMap<>();
  private final List<String> notes = new ArrayList<>();

  CustomEndpoints(Blueprint blueprint, List<CustomEndpoint> endpoints) {
    this.blueprint = blueprint;
    Set<String> paths = new HashSet<>();

    for (CustomEndpoint endpoint : endpoints) {
      Resolved resolved = resolve(endpoint);
      if (resolved == null) {
        continue;
      }
      if (!paths.add(resolved.path())) {
        continue;
      }
      byEntity.computeIfAbsent(resolved.plan().umlClass().id(), key -> new ArrayList<>()).add(resolved);
    }
  }

  List<Resolved> of(EntityPlan plan) {
    return byEntity.getOrDefault(plan.umlClass().id(), List.of());
  }

  List<Resolved> all() {
    return byEntity.values().stream().flatMap(List::stream).toList();
  }

  List<String> notes() {
    return List.copyOf(notes);
  }

  // ---------------------------------------------------------------- resolver

  private Resolved resolve(CustomEndpoint endpoint) {
    String kind = endpoint.kind() == null ? "" : endpoint.kind();
    EntityPlan plan =
        blueprint.entities().stream()
            .filter(candidate -> candidate.name().equalsIgnoreCase(String.valueOf(endpoint.entity())))
            .findFirst()
            .orElse(null);

    if (plan == null || !plan.needsCrud()) {
      notes.add(
          "El endpoint %s sobre «%s» no se generó: no es una entidad con CRUD."
              .formatted(kind, endpoint.entity()));
      return null;
    }

    switch (kind) {
      case "COUNT":
        return new Resolved(kind, plan, null, null, "/contar", "contar");

      case "BY_PARENT": {
        Link link =
            plan.links().stream()
                .filter(candidate -> candidate.kind() == Link.Kind.MANY_TO_ONE)
                .filter(candidate -> candidate.other().name().equalsIgnoreCase(String.valueOf(endpoint.parent())))
                .findFirst()
                .orElse(null);
        if (link == null) {
          notes.add(
              "El endpoint para listar %s por %s no se generó: no hay una relación 1 a muchos entre ellas."
                  .formatted(plan.name(), endpoint.parent()));
          return null;
        }
        return new Resolved(
            kind,
            plan,
            null,
            link,
            "/de-" + segment(link.other().name()) + "/{id}",
            "listarPor" + Names.pascal(link.other().name()));
      }

      case "FILTER_BY_FIELD":
      case "RANGE":
      case "EXISTS": {
        UmlAttribute attribute =
            plan.columns().stream()
                .filter(candidate -> candidate.name().equalsIgnoreCase(String.valueOf(endpoint.field())))
                .findFirst()
                .orElse(null);
        if (attribute == null) {
          notes.add(
              "El endpoint %s sobre %s.%s no se generó: el atributo no es una columna."
                  .formatted(kind, plan.name(), endpoint.field()));
          return null;
        }
        if (kind.equals("RANGE") && !ORDERED.contains(attribute.dataType())) {
          notes.add(
              "El rango sobre %s.%s no se generó: hace falta un número o una fecha."
                  .formatted(plan.name(), attribute.name()));
          return null;
        }
        String field = Names.pascal(attribute.name());
        return switch (kind) {
          case "FILTER_BY_FIELD" ->
              new Resolved(kind, plan, attribute, null, "/por-" + segment(attribute.name()), "buscarPor" + field);
          case "RANGE" ->
              new Resolved(
                  kind, plan, attribute, null, "/por-" + segment(attribute.name()) + "/rango", "buscarPor" + field + "EnRango");
          default ->
              new Resolved(kind, plan, attribute, null, "/existe-" + segment(attribute.name()), "existePor" + field);
        };
      }

      default:
        notes.add("El endpoint de tipo «%s» no se reconoce y no se generó.".formatted(kind));
        return null;
    }
  }

  /** «fechaAlta» da «fecha-alta», como segment() en endpoint-proposals.ts. */
  static String segment(String name) {
    return Names.snake(name).toLowerCase(Locale.ROOT).replace('_', '-');
  }

  // ----------------------------------------------------------- repositorio

  List<MethodSpec> repositoryMethods(EntityPlan plan) {
    List<MethodSpec> methods = new ArrayList<>();
    ClassName entity = blueprint.entityType(plan.umlClass());
    TypeName list = ParameterizedTypeName.get(ClassName.get(List.class), entity);
    String jpqlEntity = entity.simpleName();

    for (Resolved endpoint : of(plan)) {
      if (endpoint.kind().equals("COUNT")) {
        continue; // count() ya lo da JpaRepository.
      }
      MethodSpec.Builder method =
          MethodSpec.methodBuilder(endpoint.methodName())
              .addJavadoc("Endpoint aceptado en el chat: GET $L\n", endpoint.path())
              .addModifiers(Modifier.PUBLIC, Modifier.ABSTRACT);

      switch (endpoint.kind()) {
        case "FILTER_BY_FIELD" -> {
          UmlAttribute attribute = endpoint.attribute();
          String jpql =
              isText(attribute)
                  ? "select e from %s e where lower(e.%s) like lower(concat('%%', :valor, '%%'))"
                      .formatted(jpqlEntity, attribute.name())
                  : "select e from %s e where e.%s = :valor".formatted(jpqlEntity, attribute.name());
          method.addAnnotation(query(jpql)).returns(list).addParameter(param(typeOf(attribute), "valor"));
        }
        case "RANGE" -> {
          UmlAttribute attribute = endpoint.attribute();
          method
              .addAnnotation(
                  query(
                      "select e from %s e where e.%s between :desde and :hasta"
                          .formatted(jpqlEntity, attribute.name())))
              .returns(list)
              .addParameter(param(typeOf(attribute), "desde"))
              .addParameter(param(typeOf(attribute), "hasta"));
        }
        case "EXISTS" -> {
          UmlAttribute attribute = endpoint.attribute();
          method
              .addAnnotation(
                  query(
                      "select case when count(e) > 0 then true else false end from %s e where e.%s = :valor"
                          .formatted(jpqlEntity, attribute.name())))
              .returns(TypeName.BOOLEAN)
              .addParameter(param(typeOf(attribute), "valor"));
        }
        case "BY_PARENT" ->
            method
                .addAnnotation(
                    query(
                        "select e from %s e where e.%s.%s = :id"
                            .formatted(jpqlEntity, endpoint.link().field(), EntityPlan.ID_NAME)))
                .returns(list)
                .addParameter(param(EntityPlan.ID_TYPE, "id"));
        default -> {}
      }
      methods.add(method.build());
    }
    return methods;
  }

  // ---------------------------------------------------------------- servicio

  List<MethodSpec> serviceMethods(EntityPlan plan) {
    List<MethodSpec> methods = new ArrayList<>();
    ClassName entity = blueprint.entityType(plan.umlClass());
    TypeName list = ParameterizedTypeName.get(ClassName.get(List.class), entity);
    AnnotationSpec readOnly =
        AnnotationSpec.builder(Jpa.TRANSACTIONAL).addMember("readOnly", "$L", true).build();

    for (Resolved endpoint : of(plan)) {
      MethodSpec.Builder method =
          MethodSpec.methodBuilder(endpoint.methodName())
              .addJavadoc("Endpoint aceptado en el chat: GET $L\n", endpoint.path())
              .addModifiers(Modifier.PUBLIC)
              .addAnnotation(readOnly);

      switch (endpoint.kind()) {
        case "COUNT" -> method.returns(TypeName.LONG).addStatement("return this.repository.count()");
        case "BY_PARENT" ->
            method
                .returns(list)
                .addParameter(EntityPlan.ID_TYPE, "id")
                .addStatement("return this.repository.$L(id)", endpoint.methodName());
        case "RANGE" ->
            method
                .returns(list)
                .addParameter(typeOf(endpoint.attribute()), "desde")
                .addParameter(typeOf(endpoint.attribute()), "hasta")
                .addStatement("return this.repository.$L(desde, hasta)", endpoint.methodName());
        case "EXISTS" ->
            method
                .returns(TypeName.BOOLEAN)
                .addParameter(typeOf(endpoint.attribute()), "valor")
                .addStatement("return this.repository.$L(valor)", endpoint.methodName());
        default ->
            method
                .returns(list)
                .addParameter(typeOf(endpoint.attribute()), "valor")
                .addStatement("return this.repository.$L(valor)", endpoint.methodName());
      }
      methods.add(method.build());
    }
    return methods;
  }

  // ------------------------------------------------------------ controlador

  List<MethodSpec> controllerMethods(EntityPlan plan) {
    List<MethodSpec> methods = new ArrayList<>();
    ClassName entity = blueprint.entityType(plan.umlClass());
    TypeName list = ParameterizedTypeName.get(ClassName.get(List.class), entity);
    TypeName responseOfList = ParameterizedTypeName.get(Jpa.RESPONSE_ENTITY, list);
    ClassName map = ClassName.get(Map.class);

    for (Resolved endpoint : of(plan)) {
      MethodSpec.Builder method =
          MethodSpec.methodBuilder(endpoint.methodName())
              .addJavadoc("Endpoint aceptado en el chat con la IA.\n")
              .addModifiers(Modifier.PUBLIC)
              .addAnnotation(
                  AnnotationSpec.builder(Jpa.GET_MAPPING)
                      .addMember("value", "$S", endpoint.relativePath())
                      .build());

      switch (endpoint.kind()) {
        case "COUNT" ->
            method
                .returns(
                    ParameterizedTypeName.get(
                        Jpa.RESPONSE_ENTITY,
                        ParameterizedTypeName.get(map, ClassName.get(String.class), ClassName.get(Long.class))))
                .addStatement("return $T.ok($T.of($S, this.service.contar()))", Jpa.RESPONSE_ENTITY, Map.class, "total");
        case "EXISTS" ->
            method
                .returns(
                    ParameterizedTypeName.get(
                        Jpa.RESPONSE_ENTITY,
                        ParameterizedTypeName.get(map, ClassName.get(String.class), ClassName.get(Boolean.class))))
                .addParameter(requestParam(endpoint.attribute(), "valor"))
                .addStatement(
                    "return $T.ok($T.of($S, this.service.$L(valor)))",
                    Jpa.RESPONSE_ENTITY,
                    Map.class,
                    "existe",
                    endpoint.methodName());
        case "BY_PARENT" ->
            method
                .returns(responseOfList)
                .addParameter(
                    ParameterSpec.builder(EntityPlan.ID_TYPE, "id")
                        .addAnnotation(
                            AnnotationSpec.builder(Jpa.PATH_VARIABLE).addMember("value", "$S", "id").build())
                        .build())
                .addStatement("return $T.ok(this.service.$L(id))", Jpa.RESPONSE_ENTITY, endpoint.methodName());
        case "RANGE" ->
            method
                .returns(responseOfList)
                .addParameter(requestParam(endpoint.attribute(), "desde"))
                .addParameter(requestParam(endpoint.attribute(), "hasta"))
                .addStatement(
                    "return $T.ok(this.service.$L(desde, hasta))", Jpa.RESPONSE_ENTITY, endpoint.methodName());
        default ->
            method
                .returns(responseOfList)
                .addParameter(requestParam(endpoint.attribute(), "valor"))
                .addStatement("return $T.ok(this.service.$L(valor))", Jpa.RESPONSE_ENTITY, endpoint.methodName());
      }
      methods.add(method.build());
    }
    return methods;
  }

  // ---------------------------------------------------------------- piezas

  private static boolean isText(UmlAttribute attribute) {
    return "String".equals(attribute.dataType()) || "Text".equals(attribute.dataType());
  }

  private static TypeName typeOf(UmlAttribute attribute) {
    TypeName type = JavaTypes.of(attribute.dataType());
    return type == null ? ClassName.get(String.class) : type.box();
  }

  private static AnnotationSpec query(String jpql) {
    return AnnotationSpec.builder(QUERY).addMember("value", "$S", jpql).build();
  }

  private static ParameterSpec param(TypeName type, String name) {
    return ParameterSpec.builder(type, name)
        .addAnnotation(AnnotationSpec.builder(PARAM).addMember("value", "$S", name).build())
        .build();
  }

  /** Un parámetro de la URL; las fechas, en ISO (AAAA-MM-DD y AAAA-MM-DDTHH:MM:SS). */
  private static ParameterSpec requestParam(UmlAttribute attribute, String name) {
    ParameterSpec.Builder parameter =
        ParameterSpec.builder(typeOf(attribute), name)
            .addAnnotation(AnnotationSpec.builder(REQUEST_PARAM).addMember("value", "$S", name).build());

    String iso =
        switch (String.valueOf(attribute.dataType())) {
          case "LocalDate", "Date" -> "DATE";
          case "LocalDateTime", "DateTime" -> "DATE_TIME";
          default -> null;
        };
    if (iso != null) {
      parameter.addAnnotation(
          AnnotationSpec.builder(DATE_TIME_FORMAT)
              .addMember("iso", "$T.ISO.$L", DATE_TIME_FORMAT, iso)
              .build());
    }
    return parameter.build();
  }
}
