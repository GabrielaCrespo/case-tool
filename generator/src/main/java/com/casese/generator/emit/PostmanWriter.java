package com.casese.generator.emit;

import com.casese.generator.java.Names;
import com.casese.generator.model.UmlAttribute;
import com.casese.generator.plan.Blueprint;
import com.casese.generator.plan.EntityPlan;
import com.casese.generator.plan.Link;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * La colección de Postman del backend generado ({@code postman_collection.json}).
 *
 * <p>Una carpeta por entidad con sus cinco peticiones del CRUD —las de crear y
 * editar con un cuerpo de ejemplo que respeta los tipos del diagrama y las
 * referencias a otras entidades—, una carpeta con los endpoints aceptados en
 * el chat con la IA y otra con las comprobaciones del sistema. Todas las URL
 * cuelgan de la variable {@code base_url}: en local es {@code
 * http://localhost:8080}, y la herramienta la cambia por la URL pública cuando
 * el backend está publicado.
 */
final class PostmanWriter {

  private static final ObjectMapper MAPPER =
      new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

  private static final String SCHEMA =
      "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

  private final Blueprint blueprint;
  private final CustomEndpoints custom;

  PostmanWriter(Blueprint blueprint, CustomEndpoints custom) {
    this.blueprint = blueprint;
    this.custom = custom;
  }

  String write() {
    ObjectNode collection = MAPPER.createObjectNode();

    ObjectNode info = collection.putObject("info");
    info.put("name", blueprint.model().name() + " — backend generado");
    info.put(
        "description",
        "Generada por CASE-Tool a partir del diagrama «" + blueprint.model().name() + "». "
            + "Cambie la variable base_url si el backend no está en http://localhost:8080.");
    info.put("schema", SCHEMA);

    ArrayNode items = collection.putArray("item");

    for (EntityPlan plan : blueprint.entities()) {
      if (!plan.needsCrud()) {
        continue;
      }
      String base = Names.restPath(plan.name());
      ObjectNode folder = items.addObject();
      folder.put("name", plan.name());
      ArrayNode requests = folder.putArray("item");

      requests.add(request("Listar " + plan.name(), "GET", base, Map.of(), null));
      requests.add(request("Obtener " + plan.name() + " por id", "GET", base + "/1", Map.of(), null));
      requests.add(request("Crear " + plan.name(), "POST", base, Map.of(), body(plan)));
      requests.add(request("Editar " + plan.name(), "PUT", base + "/1", Map.of(), body(plan)));
      requests.add(request("Borrar " + plan.name(), "DELETE", base + "/1", Map.of(), null));
    }

    List<CustomEndpoints.Resolved> accepted = custom.all();
    if (!accepted.isEmpty()) {
      ObjectNode folder = items.addObject();
      folder.put("name", "Endpoints aceptados en el chat");
      folder.put("description", "Los endpoints que la IA del chat sugirió y el equipo aceptó.");
      ArrayNode requests = folder.putArray("item");
      for (CustomEndpoints.Resolved endpoint : accepted) {
        requests.add(customRequest(endpoint));
      }
    }

    ObjectNode system = items.addObject();
    system.put("name", "Sistema");
    ArrayNode checks = system.putArray("item");
    checks.add(request("¿Está vivo?", "GET", "/actuator/health", Map.of(), null));
    checks.add(request("Modelo del backend (_meta)", "GET", "/api/_meta", Map.of(), null));

    ArrayNode variables = collection.putArray("variable");
    ObjectNode baseUrl = variables.addObject();
    baseUrl.put("key", "base_url");
    baseUrl.put("value", "http://localhost:8080");

    try {
      return MAPPER.writeValueAsString(collection);
    } catch (JsonProcessingException error) {
      throw new IllegalStateException("No se pudo escribir la colección de Postman.", error);
    }
  }

  private ObjectNode customRequest(CustomEndpoints.Resolved endpoint) {
    String path = endpoint.path();
    Map<String, String> query = Map.of();

    switch (endpoint.kind()) {
      case "FILTER_BY_FIELD", "EXISTS" ->
          query = Map.of("valor", example(endpoint.attribute().dataType(), 0));
      case "RANGE" ->
          query =
              Map.of(
                  "desde", example(endpoint.attribute().dataType(), 0),
                  "hasta", example(endpoint.attribute().dataType(), 1));
      case "BY_PARENT" -> path = path.replace("{id}", "1");
      default -> {}
    }

    String name =
        switch (endpoint.kind()) {
          case "FILTER_BY_FIELD" -> "Buscar " + endpoint.plan().name() + " por " + endpoint.attribute().name();
          case "RANGE" -> endpoint.plan().name() + " por rango de " + endpoint.attribute().name();
          case "EXISTS" -> "¿Existe " + endpoint.plan().name() + " con ese " + endpoint.attribute().name() + "?";
          case "BY_PARENT" -> endpoint.plan().name() + " de un " + endpoint.link().other().name();
          default -> "Contar " + endpoint.plan().name();
        };
    return request(name, "GET", path, query, null);
  }

  private static ObjectNode request(
      String name, String method, String path, Map<String, String> query, ObjectNode body) {

    ObjectNode item = MAPPER.createObjectNode();
    item.put("name", name);
    ObjectNode request = item.putObject("request");
    request.put("method", method);

    ArrayNode headers = request.putArray("header");
    if (body != null) {
      ObjectNode header = headers.addObject();
      header.put("key", "Content-Type");
      header.put("value", "application/json");
    }

    // Orden estable de los parámetros: desde antes que hasta.
    List<Map.Entry<String, String>> params =
        query.entrySet().stream().sorted(Map.Entry.comparingByKey()).toList();
    StringBuilder raw = new StringBuilder("{{base_url}}").append(path);
    if (!params.isEmpty()) {
      raw.append('?');
      for (int i = 0; i < params.size(); i++) {
        if (i > 0) raw.append('&');
        raw.append(params.get(i).getKey()).append('=').append(params.get(i).getValue());
      }
    }

    ObjectNode url = request.putObject("url");
    url.put("raw", raw.toString());
    url.putArray("host").add("{{base_url}}");
    ArrayNode segments = url.putArray("path");
    for (String segment : path.split("/")) {
      if (!segment.isEmpty()) segments.add(segment);
    }
    if (!params.isEmpty()) {
      ArrayNode queryNode = url.putArray("query");
      for (Map.Entry<String, String> param : params) {
        ObjectNode entry = queryNode.addObject();
        entry.put("key", param.getKey());
        entry.put("value", param.getValue());
      }
    }

    if (body != null) {
      ObjectNode bodyNode = request.putObject("body");
      bodyNode.put("mode", "raw");
      try {
        bodyNode.put("raw", MAPPER.writeValueAsString(body));
      } catch (JsonProcessingException error) {
        throw new IllegalStateException(error);
      }
      bodyNode.putObject("options").putObject("raw").put("language", "json");
    }
    return item;
  }

  /** Un cuerpo de ejemplo: cada columna con un valor de su tipo y cada referencia por id. */
  private static ObjectNode body(EntityPlan plan) {
    ObjectNode body = MAPPER.createObjectNode();
    for (UmlAttribute attribute : plan.columns()) {
      String key = Names.jsonProperty(attribute.name());
      switch (String.valueOf(attribute.dataType())) {
        case "Integer", "Long" -> body.put(key, 1);
        case "Double", "Float" -> body.put(key, 10.5);
        case "BigDecimal" -> body.put(key, new BigDecimal("100.00"));
        case "Boolean" -> body.put(key, true);
        default -> body.put(key, example(attribute.dataType(), 0));
      }
    }
    for (Link link : plan.links()) {
      if (!link.isCollection() && link.isOwner()) {
        body.putObject(Names.jsonProperty(link.field())).put(EntityPlan.ID_NAME, 1);
      }
    }
    return body;
  }

  /** Igual que exampleOf() en endpoint-proposals.ts, para que el chat y Postman coincidan. */
  static String example(String dataType, int variant) {
    return switch (String.valueOf(dataType)) {
      case "Integer", "Long" -> variant == 0 ? "1" : "100";
      case "Double", "Float" -> variant == 0 ? "10.5" : "99.9";
      case "BigDecimal" -> variant == 0 ? "100.00" : "500.00";
      case "Boolean" -> "true";
      case "LocalDate", "Date" -> variant == 0 ? "2026-01-01" : "2026-12-31";
      case "LocalDateTime", "DateTime" -> variant == 0 ? "2026-01-01T08:00:00" : "2026-12-31T18:00:00";
      case "UUID" -> "3fa85f64-5717-4562-b3fc-2c963f66afa6";
      default -> "texto";
    };
  }
}
