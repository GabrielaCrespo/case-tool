import { randomUUID } from 'node:crypto';
import type { FullDiagramResponse } from '../diagrams/diagrams.service.js';
import { PRIMARY_KEY } from '../diagrams/uml-catalog.js';

/**
 * Endpoints que la IA del chat recomienda para el backend generado.
 *
 * Además de responder y de proponer cambios al diagrama, la IA puede sugerir
 * endpoints a medida —más allá del CRUD que toda entidad ya tiene—. Cada
 * sugerencia llega al chat como una tarjeta que cualquiera del equipo acepta o
 * rechaza, con un «Ver flujo» que explica cómo va a funcionar. Los aceptados se
 * escriben de verdad en el backend al generarlo (CU07) y entran en su
 * colección de Postman.
 *
 * La IA no escribe código: elige un tipo de un catálogo cerrado y la entidad y
 * el campo sobre los que actúa. Cada tipo es una consulta que el generador sabe
 * construir y que compila seguro, de modo que aceptar una sugerencia nunca deja
 * un backend roto. Lo que se valida aquí contra el diagrama vuelve a validarse
 * en el generador.
 *
 * Todo lo de este archivo es puro —recibe el diagrama y devuelve datos— para
 * poder probarlo sin base ni modelo.
 */

export type EndpointKind = 'FILTER_BY_FIELD' | 'RANGE' | 'BY_PARENT' | 'COUNT' | 'EXISTS';

export const ENDPOINT_KINDS: EndpointKind[] = ['FILTER_BY_FIELD', 'RANGE', 'BY_PARENT', 'COUNT', 'EXISTS'];

/** Lo que identifica un endpoint: con esto el generador sabe qué escribir. */
export interface EndpointSpec {
  kind: EndpointKind;
  /** La entidad que devuelve, con su nombre exacto en el diagrama. */
  entity: string;
  /** El atributo por el que filtra (FILTER_BY_FIELD, RANGE, EXISTS). */
  field: string | null;
  /** La entidad «uno» de la relación (BY_PARENT). */
  parent: string | null;
}

export type EndpointDecision = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface EndpointParam {
  name: string;
  /** Tipo del diagrama (String, Integer, LocalDate…). */
  type: string;
  where: 'query' | 'path';
  example: string;
}

/** Un mensaje del diagrama de secuencia de «Ver flujo». */
export interface EndpointFlowStep {
  from: number;
  to: number;
  label: string;
  /** Una vuelta: se dibuja con línea discontinua. */
  reply: boolean;
}

export interface EndpointResponse {
  status: number;
  description: string;
  example: string | null;
}

/** Todo lo que enseña «Ver flujo»: se calcula al proponerlo y se guarda. */
export interface EndpointDetail {
  method: 'GET';
  path: string;
  params: EndpointParam[];
  /** La ruta con valores de ejemplo, lista para probar. */
  example_url: string;
  title: string;
  description: string;
  /** Por qué lo recomienda la IA, con sus palabras. */
  purpose: string;
  layers: { controller: string; service: string; repository: string };
  /** La firma del método en cada capa. */
  java: { controller: string; service: string; repository: string };
  /** La consulta JPQL que lleva el repositorio (null si usa una de Spring Data). */
  jpql: string | null;
  sql: string;
  participants: string[];
  steps: EndpointFlowStep[];
  responses: EndpointResponse[];
}

/** Lo que se guarda en chat_messages.proposed_actions.endpoints. */
export interface StoredEndpoint {
  id: string;
  spec: EndpointSpec;
  detail: EndpointDetail;
  status: EndpointDecision;
  decided_by: { id: string; full_name: string } | null;
  decided_at: string | null;
}

type DiagramClass = FullDiagramResponse['classes'][number];
type DiagramAttribute = DiagramClass['attributes'][number];

// ------------------------------------------------------------------ nombres
//
// Las mismas reglas que generator/src/main/java/.../java/Names.java: la ruta
// que enseña el chat tiene que ser la que escribe el generador.

export function pascal(name: string): string {
  return name.length === 0 ? name : name.charAt(0).toUpperCase() + name.slice(1);
}

export function camel(name: string): string {
  let index = 0;
  let out = '';
  while (index < name.length && isUpper(name.charAt(index))) {
    out += name.charAt(index).toLowerCase();
    index += 1;
  }
  return index === 0 ? name : out + name.slice(index);
}

export function jsonProperty(field: string): string {
  return camel(pascal(field));
}

export function snake(name: string): string {
  let out = '';
  for (let index = 0; index < name.length; index += 1) {
    const current = name.charAt(index);
    if (isUpper(current) && index > 0) {
      const previous = name.charAt(index - 1);
      const afterLower = isLower(previous) || /[0-9]/.test(previous);
      const startsWord = index + 1 < name.length && isLower(name.charAt(index + 1));
      if (afterLower || (isUpper(previous) && startsWord)) {
        out += '_';
      }
    }
    out += current.toLowerCase();
  }
  return out;
}

export function pluralize(word: string): string {
  if (word.length === 0) return word;
  const last = word.charAt(word.length - 1).toLowerCase();
  if (last === 'z') return `${word.slice(0, -1)}ces`;
  if (last === 's' || last === 'x') return word;
  if ('aeiou'.includes(last)) return `${word}s`;
  return `${word}es`;
}

/** «Cliente» da «/api/clientes», como Names.restPath. */
export function restPath(className: string): string {
  return `/api/${pluralize(snake(className).toLowerCase()).replace(/_/g, '-')}`;
}

/** Un trozo de ruta a partir de un nombre: «fechaAlta» da «fecha-alta». */
export function segment(name: string): string {
  return snake(name).toLowerCase().replace(/_/g, '-');
}

function isUpper(character: string): boolean {
  return character !== character.toLowerCase() && character === character.toUpperCase();
}

function isLower(character: string): boolean {
  return character !== character.toUpperCase() && character === character.toLowerCase();
}

function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s_-]/g, '');
}

// ----------------------------------------------------------------- tipos

/** Los tipos del catálogo, con su tipo Java (uml-catalog.ts). */
const JAVA_TYPES: Record<string, string> = {
  String: 'String',
  Text: 'String',
  Integer: 'Integer',
  Long: 'Long',
  Double: 'Double',
  Float: 'Float',
  Boolean: 'Boolean',
  BigDecimal: 'BigDecimal',
  LocalDate: 'LocalDate',
  Date: 'LocalDate',
  LocalDateTime: 'LocalDateTime',
  DateTime: 'LocalDateTime',
  UUID: 'UUID',
};

/** Los que admiten «entre un valor y otro». */
const ORDERED_JAVA_TYPES = new Set(['Integer', 'Long', 'Double', 'Float', 'BigDecimal', 'LocalDate', 'LocalDateTime']);

function javaTypeOf(dataType: string | null): string | null {
  return dataType === null ? null : (JAVA_TYPES[dataType] ?? null);
}

function exampleOf(javaType: string, variant = 0): string {
  switch (javaType) {
    case 'Integer':
    case 'Long':
      return String(variant === 0 ? 1 : 100);
    case 'Double':
    case 'Float':
      return variant === 0 ? '10.5' : '99.9';
    case 'BigDecimal':
      return variant === 0 ? '100.00' : '500.00';
    case 'Boolean':
      return 'true';
    case 'LocalDate':
      return variant === 0 ? '2026-01-01' : '2026-12-31';
    case 'LocalDateTime':
      return variant === 0 ? '2026-01-01T08:00:00' : '2026-12-31T18:00:00';
    case 'UUID':
      return '3fa85f64-5717-4562-b3fc-2c963f66afa6';
    default:
      return 'texto';
  }
}

/** El valor de ejemplo tal como iría en un JSON. */
function jsonExample(javaType: string): unknown {
  switch (javaType) {
    case 'Integer':
    case 'Long':
      return 1;
    case 'Double':
    case 'Float':
      return 10.5;
    case 'BigDecimal':
      return 100.0;
    case 'Boolean':
      return true;
    default:
      return exampleOf(javaType);
  }
}

// ------------------------------------------------------- leer lo de la IA

export interface EndpointSuggestion {
  spec: EndpointSpec;
  purpose: string;
}

const KIND_ALIASES: Record<string, EndpointKind> = {
  filter_by_field: 'FILTER_BY_FIELD',
  filtrar: 'FILTER_BY_FIELD',
  buscar: 'FILTER_BY_FIELD',
  search: 'FILTER_BY_FIELD',
  range: 'RANGE',
  rango: 'RANGE',
  by_parent: 'BY_PARENT',
  por_relacion: 'BY_PARENT',
  hijos: 'BY_PARENT',
  count: 'COUNT',
  contar: 'COUNT',
  exists: 'EXISTS',
  existe: 'EXISTS',
};

function readString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Las sugerencias de endpoint que trae la respuesta del modelo. Se admiten los
 * nombres de campo en castellano o en inglés; lo que no se pueda leer se
 * devuelve como problema en lugar de adivinarlo.
 */
export function endpointsFrom(value: unknown): { suggestions: EndpointSuggestion[]; problems: string[] } {
  const list =
    value !== null && typeof value === 'object' ? (value as { endpoints?: unknown }).endpoints : undefined;

  if (!Array.isArray(list)) {
    return { suggestions: [], problems: [] };
  }

  const suggestions: EndpointSuggestion[] = [];
  const problems: string[] = [];

  for (const item of list.slice(0, 6)) {
    if (item === null || typeof item !== 'object') {
      problems.push('Una sugerencia de endpoint no es un objeto.');
      continue;
    }
    const record = item as Record<string, unknown>;
    const rawKind = readString(record, ['kind', 'tipo', 'type']);
    const kind = rawKind === null ? undefined : KIND_ALIASES[rawKind.toLowerCase()];
    const entity = readString(record, ['entity', 'entidad', 'clase']);

    if (kind === undefined || entity === null) {
      problems.push(`No se entendió la sugerencia de endpoint ${JSON.stringify(item).slice(0, 120)}.`);
      continue;
    }

    suggestions.push({
      spec: {
        kind,
        entity,
        field: readString(record, ['field', 'campo', 'atributo']),
        parent: readString(record, ['parent', 'padre', 'relacionada', 'relacion']),
      },
      purpose: readString(record, ['purpose', 'motivo', 'reason', 'para']) ?? '',
    });
  }

  return { suggestions, problems };
}

// ------------------------------------------------------- contra el diagrama

function isPersistent(umlClass: DiagramClass): boolean {
  const stereotype = umlClass.stereotype;
  return stereotype === null || stereotype.trim() === '' || stereotype === 'entity';
}

function isMany(multiplicity: string | null): boolean {
  return multiplicity !== null && (multiplicity === '*' || multiplicity.endsWith('..*'));
}

function findClass(diagram: FullDiagramResponse, name: string | null): DiagramClass | undefined {
  if (name === null) return undefined;
  const wanted = fold(name);
  return diagram.classes.find((umlClass) => fold(umlClass.name) === wanted);
}

/** Los atributos que el generador convierte en columnas (Blueprint.columnsOf). */
function columnsOf(umlClass: DiagramClass): DiagramAttribute[] {
  return umlClass.attributes.filter(
    (attribute) =>
      attribute.name.toLowerCase() !== PRIMARY_KEY.name.toLowerCase() &&
      attribute.name.toLowerCase() !== 'version' &&
      javaTypeOf(attribute.data_type) !== null,
  );
}

/**
 * Hay una asociación en la que cada `child` tiene un único `parent` y un
 * `parent` tiene muchos `child`: el generador le pone a `child` un @ManyToOne
 * hacia `parent`, que es lo que este endpoint consulta.
 */
function hasManyToOne(diagram: FullDiagramResponse, child: DiagramClass, parent: DiagramClass): boolean {
  return diagram.relationships.some((relationship) => {
    if (!['ASSOCIATION', 'AGGREGATION', 'COMPOSITION'].includes(relationship.relationship_type)) {
      return false;
    }
    const sourceMany = isMany(relationship.source_multiplicity);
    const targetMany = isMany(relationship.target_multiplicity);
    if (relationship.source_class_id === parent.id && relationship.target_class_id === child.id) {
      return targetMany && !sourceMany;
    }
    if (relationship.source_class_id === child.id && relationship.target_class_id === parent.id) {
      return sourceMany && !targetMany;
    }
    return false;
  });
}

export type ResolvedEndpoint =
  | { ok: true; spec: EndpointSpec; entity: DiagramClass; attribute: DiagramAttribute | null; parent: DiagramClass | null }
  | { ok: false; problem: string };

/**
 * Comprueba una sugerencia contra el diagrama y la devuelve con los nombres
 * exactos. Las reglas son las del generador: sólo entidades que tienen CRUD,
 * sólo atributos que son columnas y, en BY_PARENT, sólo relaciones que dejan
 * una clave foránea en la entidad.
 */
export function resolveEndpoint(spec: EndpointSpec, diagram: FullDiagramResponse): ResolvedEndpoint {
  const entity = findClass(diagram, spec.entity);
  if (!entity) {
    return { ok: false, problem: `«${spec.entity}» no es una clase del diagrama.` };
  }
  if (!isPersistent(entity) || entity.is_abstract) {
    return {
      ok: false,
      problem: `«${entity.name}» no tiene endpoints propios: es ${entity.is_abstract ? 'abstracta' : `«${entity.stereotype}»`}.`,
    };
  }

  const base = { kind: spec.kind, entity: entity.name, field: null, parent: null } satisfies EndpointSpec;

  if (spec.kind === 'COUNT') {
    return { ok: true, spec: base, entity, attribute: null, parent: null };
  }

  if (spec.kind === 'BY_PARENT') {
    const parent = findClass(diagram, spec.parent);
    if (!parent) {
      return { ok: false, problem: `Falta la entidad relacionada (o «${spec.parent ?? ''}» no existe).` };
    }
    if (!isPersistent(parent) || !hasManyToOne(diagram, entity, parent)) {
      return {
        ok: false,
        problem: `Para listar ${entity.name} por ${parent.name} hace falta una asociación 1 a muchos entre ellas.`,
      };
    }
    return { ok: true, spec: { ...base, parent: parent.name }, entity, attribute: null, parent };
  }

  const wanted = spec.field === null ? null : fold(spec.field);
  const attribute = columnsOf(entity).find((candidate) => fold(candidate.name) === wanted);
  if (!attribute) {
    return {
      ok: false,
      problem: `«${spec.field ?? ''}» no es un atributo con tipo de ${entity.name}.`,
    };
  }
  if (spec.kind === 'RANGE' && !ORDERED_JAVA_TYPES.has(javaTypeOf(attribute.data_type) ?? '')) {
    return {
      ok: false,
      problem: `Un rango necesita un número o una fecha, y ${entity.name}.${attribute.name} es ${attribute.data_type}.`,
    };
  }
  return { ok: true, spec: { ...base, field: attribute.name }, entity, attribute, parent: null };
}

/** Dos sugerencias iguales cuentan como una. */
export function endpointKey(spec: EndpointSpec): string {
  return [spec.kind, fold(spec.entity), fold(spec.field ?? ''), fold(spec.parent ?? '')].join('|');
}

/** La ruta del endpoint, idéntica a la que escribe el generador (CustomEndpointWriter). */
export function endpointPath(spec: EndpointSpec): string {
  const base = restPath(spec.entity);
  switch (spec.kind) {
    case 'FILTER_BY_FIELD':
      return `${base}/por-${segment(spec.field ?? '')}`;
    case 'RANGE':
      return `${base}/por-${segment(spec.field ?? '')}/rango`;
    case 'BY_PARENT':
      return `${base}/de-${segment(spec.parent ?? '')}/{id}`;
    case 'COUNT':
      return `${base}/contar`;
    case 'EXISTS':
      return `${base}/existe-${segment(spec.field ?? '')}`;
  }
}

/** El nombre del método Java, igual en el controlador y en el servicio. */
export function endpointMethodName(spec: EndpointSpec): string {
  switch (spec.kind) {
    case 'FILTER_BY_FIELD':
      return `buscarPor${pascal(spec.field ?? '')}`;
    case 'RANGE':
      return `buscarPor${pascal(spec.field ?? '')}EnRango`;
    case 'BY_PARENT':
      return `listarPor${pascal(spec.parent ?? '')}`;
    case 'COUNT':
      return 'contar';
    case 'EXISTS':
      return `existePor${pascal(spec.field ?? '')}`;
  }
}

// ------------------------------------------------------------ «Ver flujo»

function sampleRecord(entity: DiagramClass): Record<string, unknown> {
  const record: Record<string, unknown> = { id: 1, version: 0 };
  for (const attribute of columnsOf(entity)) {
    record[jsonProperty(attribute.name)] = jsonExample(javaTypeOf(attribute.data_type) ?? 'String');
  }
  return record;
}

/**
 * Lo que enseña «Ver flujo»: ruta, parámetros, qué hace cada capa, la consulta,
 * el diagrama de secuencia y las respuestas posibles. Sale de la sugerencia ya
 * resuelta, así que describe exactamente lo que se va a generar.
 */
export function describeEndpoint(resolved: Extract<ResolvedEndpoint, { ok: true }>, purpose: string): EndpointDetail {
  const { spec, entity, attribute, parent } = resolved;
  const type = pascal(entity.name);
  const table = snake(entity.name).toLowerCase();
  const path = endpointPath(spec);
  const method = endpointMethodName(spec);
  const layers = {
    controller: `${type}Controller`,
    service: `${type}Service`,
    repository: `${type}Repository`,
  };
  const list = `List<${type}>`;
  const javaType = attribute === null ? null : (javaTypeOf(attribute.data_type) ?? 'String');
  const column = attribute === null ? null : snake(attribute.name).toLowerCase();
  const record = sampleRecord(entity);

  let params: EndpointParam[] = [];
  let title = '';
  let description = '';
  let jpql: string | null = null;
  let sql = '';
  let repositoryCall = '';
  let repositorySignature = '';
  let returns = list;
  let okExample: unknown = [record];
  let callArgs = '';

  switch (spec.kind) {
    case 'FILTER_BY_FIELD': {
      const text = javaType === 'String';
      params = [{ name: 'valor', type: attribute!.data_type!, where: 'query', example: exampleOf(javaType!) }];
      title = `Buscar ${entity.name} por ${attribute!.name}`;
      description = text
        ? `Devuelve los registros de ${entity.name} cuyo ${attribute!.name} contiene el texto buscado, sin distinguir mayúsculas.`
        : `Devuelve los registros de ${entity.name} cuyo ${attribute!.name} es igual al valor indicado.`;
      jpql = text
        ? `select e from ${type} e where lower(e.${attribute!.name}) like lower(concat('%', :valor, '%'))`
        : `select e from ${type} e where e.${attribute!.name} = :valor`;
      sql = text
        ? `SELECT * FROM ${table} WHERE LOWER(${column}) LIKE LOWER('%' || ? || '%')`
        : `SELECT * FROM ${table} WHERE ${column} = ?`;
      repositorySignature = `${list} ${method}(${javaType} valor)`;
      repositoryCall = `${method}(valor)`;
      callArgs = 'valor';
      break;
    }
    case 'RANGE': {
      params = [
        { name: 'desde', type: attribute!.data_type!, where: 'query', example: exampleOf(javaType!, 0) },
        { name: 'hasta', type: attribute!.data_type!, where: 'query', example: exampleOf(javaType!, 1) },
      ];
      title = `${entity.name} por rango de ${attribute!.name}`;
      description = `Devuelve los registros de ${entity.name} cuyo ${attribute!.name} está entre «desde» y «hasta», ambos incluidos.`;
      jpql = `select e from ${type} e where e.${attribute!.name} between :desde and :hasta`;
      sql = `SELECT * FROM ${table} WHERE ${column} BETWEEN ? AND ?`;
      repositorySignature = `${list} ${method}(${javaType} desde, ${javaType} hasta)`;
      repositoryCall = `${method}(desde, hasta)`;
      callArgs = 'desde, hasta';
      break;
    }
    case 'BY_PARENT': {
      const parentName = parent!.name;
      const link = camel(parentName);
      params = [{ name: 'id', type: 'Long', where: 'path', example: '1' }];
      title = `${entity.name} de un ${parentName}`;
      description = `Devuelve los registros de ${entity.name} que pertenecen al ${parentName} indicado por su id. Si no tiene ninguno, devuelve una lista vacía.`;
      jpql = `select e from ${type} e where e.${link}.id = :id`;
      sql = `SELECT * FROM ${table} WHERE ${snake(parentName).toLowerCase()}_id = ?`;
      repositorySignature = `${list} ${method}(Long id)`;
      repositoryCall = `${method}(id)`;
      callArgs = 'id';
      break;
    }
    case 'COUNT': {
      title = `Contar ${entity.name}`;
      description = `Devuelve cuántos registros de ${entity.name} hay guardados.`;
      jpql = null;
      sql = `SELECT COUNT(*) FROM ${table}`;
      repositorySignature = 'long count()  // de Spring Data';
      repositoryCall = 'count()';
      returns = 'Map<String, Long>';
      okExample = { total: 12 };
      break;
    }
    case 'EXISTS': {
      params = [{ name: 'valor', type: attribute!.data_type!, where: 'query', example: exampleOf(javaType!) }];
      title = `¿Existe ${entity.name} con ese ${attribute!.name}?`;
      description = `Dice si hay algún registro de ${entity.name} cuyo ${attribute!.name} es igual al valor indicado. Sirve para comprobar antes de crear uno repetido.`;
      jpql = `select case when count(e) > 0 then true else false end from ${type} e where e.${attribute!.name} = :valor`;
      sql = `SELECT COUNT(*) > 0 FROM ${table} WHERE ${column} = ?`;
      repositorySignature = `boolean ${method}(${javaType} valor)`;
      repositoryCall = `${method}(valor)`;
      callArgs = 'valor';
      returns = 'Map<String, Boolean>';
      okExample = { existe: true };
      break;
    }
  }

  const query = params.filter((param) => param.where === 'query');
  const filledPath = params.reduce(
    (current, param) => (param.where === 'path' ? current.replace(`{${param.name}}`, param.example) : current),
    path,
  );
  const example_url =
    query.length === 0
      ? filledPath
      : `${filledPath}?${query.map((param) => `${param.name}=${encodeURIComponent(param.example)}`).join('&')}`;
  const requestLabel =
    query.length === 0 ? `GET ${path}` : `GET ${path}?${query.map((param) => `${param.name}=…`).join('&')}`;
  const controllerParams = params
    .map((param) =>
      param.where === 'path'
        ? `@PathVariable Long ${param.name}`
        : `@RequestParam ${javaTypeOf(param.type) ?? 'String'} ${param.name}`,
    )
    .join(', ');

  const responses: EndpointResponse[] = [
    { status: 200, description: 'OK: la consulta se hizo.', example: JSON.stringify(okExample, null, 2) },
  ];
  if (params.length > 0) {
    responses.push({
      status: 400,
      description:
        spec.kind === 'BY_PARENT'
          ? 'El id no es un número.'
          : 'Falta un parámetro o no tiene el formato del tipo (número, fecha AAAA-MM-DD…).',
      example: null,
    });
  }

  return {
    method: 'GET',
    path,
    params,
    example_url,
    title,
    description,
    purpose,
    layers,
    java: {
      controller: `ResponseEntity<${returns}> ${method}(${controllerParams})`,
      service: `${returns} ${method}(${params.map((param) => `${javaTypeOf(param.type) ?? 'Long'} ${param.name}`).join(', ')})`,
      repository: repositorySignature,
    },
    jpql,
    sql,
    participants: ['Cliente (Postman)', layers.controller, layers.service, layers.repository, 'PostgreSQL'],
    steps: [
      { from: 0, to: 1, label: requestLabel, reply: false },
      { from: 1, to: 2, label: `${method}(${callArgs})`, reply: false },
      { from: 2, to: 3, label: repositoryCall, reply: false },
      { from: 3, to: 4, label: sql, reply: false },
      { from: 4, to: 3, label: spec.kind === 'COUNT' || spec.kind === 'EXISTS' ? 'resultado' : 'filas', reply: true },
      {
        from: 3,
        to: 2,
        label: spec.kind === 'COUNT' ? 'long' : spec.kind === 'EXISTS' ? 'boolean' : list,
        reply: true,
      },
      { from: 2, to: 1, label: returns, reply: true },
      { from: 1, to: 0, label: '200 OK · JSON', reply: true },
    ],
    responses,
  };
}

/** Una sugerencia ya comprobada, lista para guardar en el mensaje. */
export function storedEndpoint(
  resolved: Extract<ResolvedEndpoint, { ok: true }>,
  purpose: string,
): StoredEndpoint {
  return {
    id: randomUUID(),
    spec: resolved.spec,
    detail: describeEndpoint(resolved, purpose),
    status: 'PENDING',
    decided_by: null,
    decided_at: null,
  };
}

/** Lee lo guardado en proposed_actions.endpoints; lo que no tenga la forma se descarta. */
export function readStoredEndpoints(value: unknown): StoredEndpoint[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is StoredEndpoint =>
      item !== null &&
      typeof item === 'object' &&
      typeof (item as StoredEndpoint).id === 'string' &&
      typeof (item as StoredEndpoint).spec === 'object' &&
      typeof (item as StoredEndpoint).detail === 'object' &&
      ['PENDING', 'ACCEPTED', 'REJECTED'].includes((item as StoredEndpoint).status),
  );
}

/** Una línea por endpoint, para contarle al modelo qué hay y qué se decidió. */
export function endpointLine(endpoint: Pick<StoredEndpoint, 'detail' | 'status'>): string {
  const state =
    endpoint.status === 'ACCEPTED' ? 'aceptado' : endpoint.status === 'REJECTED' ? 'rechazado' : 'pendiente';
  return `GET ${endpoint.detail.path} — ${endpoint.detail.title} [${state}]`;
}

/** Instrucciones para el modelo: qué puede sugerir y cómo escribirlo. */
export function endpointInstructions(proactive = false): string[] {
  return [
    '',
    'Endpoints del backend: cada entidad ya tiene su CRUD (listar, obtener, crear, editar y borrar). ' +
      (proactive
        ? 'Como desarrollador del equipo, piensa en cómo se va a usar el backend: siempre que la pregunta toque ' +
          'una entidad, una consulta o el backend, y no solo cuando te los pidan, sugiere los endpoints que harían falta, '
        : 'Cuando te pidan endpoints, consultas o ideas para el backend, o cuando uno ayude claramente a lo que ' +
          'se pregunta, ') +
      'sugiere hasta 3 endpoints adicionales en "endpoints": el equipo verá una tarjeta para ' +
      'aceptarlos o rechazarlos, y los aceptados se generan en el backend y en su colección de Postman. ' +
      'Si no vienen al caso, "endpoints" va vacío. En "reply" explica por qué los propones, sin repetir las rutas.',
    'Sólo puedes usar estos tipos, con los nombres exactos de las clases y atributos del diagrama actual:',
    '- {"kind": "FILTER_BY_FIELD", "entity": "Clase", "field": "atributo", "purpose": "para qué sirve"}: buscar por un atributo (texto: contiene; otros: igual).',
    '- {"kind": "RANGE", "entity": "Clase", "field": "atributo", "purpose": "…"}: entre dos valores; sólo atributos numéricos o de fecha.',
    '- {"kind": "BY_PARENT", "entity": "ClaseHija", "parent": "ClasePadre", "purpose": "…"}: los registros de una entidad que pertenecen a otra; sólo si hay una asociación 1 a muchos entre ellas.',
    '- {"kind": "COUNT", "entity": "Clase", "purpose": "…"}: cuántos registros hay.',
    '- {"kind": "EXISTS", "entity": "Clase", "field": "atributo", "purpose": "…"}: si existe un registro con ese valor; útil para atributos únicos.',
    'No repitas endpoints que ya figuren como aceptados o pendientes en «Endpoints del backend».',
  ];
}
