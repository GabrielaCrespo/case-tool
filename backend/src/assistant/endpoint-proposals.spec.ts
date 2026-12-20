import { describe, expect, it } from 'vitest';
import type { FullDiagramResponse } from '../diagrams/diagrams.service.js';
import { buildChatContext, chatInstructions } from './assistant-context.js';
import {
  describeEndpoint,
  endpointKey,
  endpointPath,
  endpointsFrom,
  readStoredEndpoints,
  resolveEndpoint,
  restPath,
  storedEndpoint,
} from './endpoint-proposals.js';
import { readStoredProposal } from './proposal.js';

/**
 * Los endpoints que la IA del chat sugiere para el backend generado: cómo se
 * leen de su respuesta, cómo se comprueban contra el diagrama y qué enseña
 * «Ver flujo». Las rutas tienen que ser las mismas que escribe el generador
 * Java (CustomEndpoints.java), así que se comprueban con nombres en
 * mayúsculas, que es donde las dos reglas podrían separarse.
 */
const now = new Date().toISOString();

function attribute(classId: string, name: string, dataType: string | null, index: number) {
  return {
    id: `${classId}-a${index}`,
    class_id: classId,
    name,
    data_type: dataType,
    visibility: 'private',
    is_nullable: true,
    is_unique: false,
    default_value: null,
    is_static: false,
    is_derived: false,
    is_read_only: false,
    multiplicity: null,
    order_index: index,
    created_at: now,
    updated_at: now,
  };
}

function umlClass(id: string, name: string, attributes: [string, string | null][], extra: object = {}) {
  return {
    id,
    diagram_id: 'd1',
    name,
    stereotype: null,
    is_abstract: false,
    visibility: 'public',
    pos_x: 0,
    pos_y: 0,
    width: null,
    height: null,
    created_at: now,
    updated_at: now,
    attributes: attributes.map(([name, type], index) => attribute(id, name, type, index)),
    methods: [],
    ...extra,
  };
}

const diagram: FullDiagramResponse = {
  id: 'd1',
  project_id: 'p1',
  name: 'Taller',
  description: null,
  created_by: 'u1',
  created_at: now,
  updated_at: now,
  classes: [
    umlClass('c1', 'VEHICULO', [
      ['PLACA', 'String'],
      ['ANO', 'Integer'],
      ['COLOR', null],
    ]),
    umlClass('c2', 'RECEPCION', [
      ['NRO', 'Integer'],
      ['FECHA', 'LocalDate'],
    ]),
    umlClass('c3', 'Persona', [['nombre', 'String']], { is_abstract: true }),
    umlClass('c4', 'DetalleFactura', [['cantidad', 'Integer']]),
  ],
  relationships: [
    {
      id: 'r1',
      diagram_id: 'd1',
      source_class_id: 'c1',
      target_class_id: 'c2',
      relationship_type: 'ASSOCIATION',
      source_multiplicity: '1',
      target_multiplicity: '*',
      name: null,
      source_role: null,
      target_role: null,
      is_navigable_source: true,
      is_navigable_target: true,
      created_at: now,
      updated_at: now,
    },
  ],
};

describe('nombres y rutas', () => {
  it('pluraliza como el generador', () => {
    expect(restPath('VEHICULO')).toBe('/api/vehiculos');
    expect(restPath('RECEPCION')).toBe('/api/recepciones');
    expect(restPath('DETALLEREPCEPCION')).toBe('/api/detallerepcepciones');
    expect(restPath('DetalleFactura')).toBe('/api/detalle-facturas');
    expect(restPath('Luz')).toBe('/api/luces');
  });

  it('da las mismas rutas que CustomEndpoints.java', () => {
    expect(endpointPath({ kind: 'FILTER_BY_FIELD', entity: 'VEHICULO', field: 'PLACA', parent: null })).toBe(
      '/api/vehiculos/por-placa',
    );
    expect(endpointPath({ kind: 'RANGE', entity: 'RECEPCION', field: 'FECHA', parent: null })).toBe(
      '/api/recepciones/por-fecha/rango',
    );
    expect(endpointPath({ kind: 'BY_PARENT', entity: 'RECEPCION', field: null, parent: 'VEHICULO' })).toBe(
      '/api/recepciones/de-vehiculo/{id}',
    );
    expect(endpointPath({ kind: 'COUNT', entity: 'DetalleFactura', field: null, parent: null })).toBe(
      '/api/detalle-facturas/contar',
    );
    expect(endpointPath({ kind: 'EXISTS', entity: 'VEHICULO', field: 'PLACA', parent: null })).toBe(
      '/api/vehiculos/existe-placa',
    );
  });
});

describe('endpointsFrom', () => {
  it('lee las sugerencias en castellano o en inglés y avisa de las que no entiende', () => {
    const { suggestions, problems } = endpointsFrom({
      reply: 'x',
      endpoints: [
        { kind: 'FILTER_BY_FIELD', entity: 'vehiculo', field: 'placa', purpose: 'buscar rápido' },
        { tipo: 'contar', entidad: 'RECEPCION', motivo: 'tablero' },
        { kind: 'DELETE_ALL', entity: 'VEHICULO' },
      ],
    });
    expect(suggestions).toHaveLength(2);
    expect(suggestions[1]).toEqual({
      spec: { kind: 'COUNT', entity: 'RECEPCION', field: null, parent: null },
      purpose: 'tablero',
    });
    expect(problems).toHaveLength(1);
  });

  it('sin lista no hay sugerencias', () => {
    expect(endpointsFrom({ reply: 'hola' })).toEqual({ suggestions: [], problems: [] });
  });
});

describe('resolveEndpoint', () => {
  it('devuelve los nombres exactos del diagrama', () => {
    const resolved = resolveEndpoint(
      { kind: 'FILTER_BY_FIELD', entity: 'vehiculo', field: 'placa', parent: null },
      diagram,
    );
    expect(resolved.ok && resolved.spec).toEqual({
      kind: 'FILTER_BY_FIELD',
      entity: 'VEHICULO',
      field: 'PLACA',
      parent: null,
    });
  });

  it('rechaza lo que el generador no podría escribir', () => {
    const cases = [
      { kind: 'COUNT', entity: 'Moto', field: null, parent: null },
      { kind: 'COUNT', entity: 'Persona', field: null, parent: null },
      { kind: 'FILTER_BY_FIELD', entity: 'VEHICULO', field: 'COLOR', parent: null },
      { kind: 'RANGE', entity: 'VEHICULO', field: 'PLACA', parent: null },
      { kind: 'BY_PARENT', entity: 'VEHICULO', field: null, parent: 'RECEPCION' },
      { kind: 'BY_PARENT', entity: 'DetalleFactura', field: null, parent: 'VEHICULO' },
    ] as const;
    for (const spec of cases) {
      expect(resolveEndpoint(spec, diagram).ok).toBe(false);
    }
  });

  it('admite un rango sobre una fecha y la relación 1 a muchos', () => {
    expect(resolveEndpoint({ kind: 'RANGE', entity: 'RECEPCION', field: 'FECHA', parent: null }, diagram).ok).toBe(
      true,
    );
    expect(
      resolveEndpoint({ kind: 'BY_PARENT', entity: 'RECEPCION', field: null, parent: 'vehiculo' }, diagram).ok,
    ).toBe(true);
  });

  it('considera iguales dos sugerencias que sólo cambian en mayúsculas', () => {
    expect(endpointKey({ kind: 'COUNT', entity: 'Vehiculo', field: null, parent: null })).toBe(
      endpointKey({ kind: 'COUNT', entity: 'VEHICULO', field: null, parent: null }),
    );
  });
});

describe('describeEndpoint', () => {
  it('explica el flujo completo de un rango de fechas', () => {
    const resolved = resolveEndpoint({ kind: 'RANGE', entity: 'RECEPCION', field: 'FECHA', parent: null }, diagram);
    if (!resolved.ok) throw new Error(resolved.problem);
    const detail = describeEndpoint(resolved, 'ver las recepciones de un mes');

    expect(detail.path).toBe('/api/recepciones/por-fecha/rango');
    expect(detail.example_url).toBe('/api/recepciones/por-fecha/rango?desde=2026-01-01&hasta=2026-12-31');
    expect(detail.jpql).toBe('select e from RECEPCION e where e.FECHA between :desde and :hasta');
    expect(detail.participants).toEqual([
      'Cliente (Postman)',
      'RECEPCIONController',
      'RECEPCIONService',
      'RECEPCIONRepository',
      'PostgreSQL',
    ]);
    expect(detail.steps[0]).toEqual({
      from: 0,
      to: 1,
      label: 'GET /api/recepciones/por-fecha/rango?desde=…&hasta=…',
      reply: false,
    });
    expect(detail.steps.at(-1)).toMatchObject({ from: 1, to: 0, reply: true });
    expect(detail.responses.map((response) => response.status)).toEqual([200, 400]);
    expect(detail.purpose).toBe('ver las recepciones de un mes');
  });

  it('pone el id del padre en la ruta de ejemplo', () => {
    const resolved = resolveEndpoint({ kind: 'BY_PARENT', entity: 'RECEPCION', field: null, parent: 'VEHICULO' }, diagram);
    if (!resolved.ok) throw new Error(resolved.problem);
    expect(describeEndpoint(resolved, '').example_url).toBe('/api/recepciones/de-vehiculo/1');
  });
});

describe('guardado', () => {
  it('viaja en proposed_actions junto a las acciones y se vuelve a leer', () => {
    const resolved = resolveEndpoint({ kind: 'COUNT', entity: 'VEHICULO', field: null, parent: null }, diagram);
    if (!resolved.ok) throw new Error(resolved.problem);
    const endpoint = storedEndpoint(resolved, 'tablero');
    const stored = JSON.parse(JSON.stringify({ actions: [], summary: [], endpoints: [endpoint] }));

    expect(readStoredProposal(stored)?.endpoints).toEqual([endpoint]);
    expect(readStoredEndpoints([{ id: 1 }, endpoint, null])).toEqual([endpoint]);
    expect(readStoredProposal({ actions: [], summary: [] })).toEqual({ actions: [], summary: [] });
  });
});

describe('contexto del chat', () => {
  it('le cuenta a la IA qué puede sugerir y qué ya se sugirió', () => {
    const context = buildChatContext({
      project: { name: 'Taller', description: null },
      mode: 'ANSWER',
      memory: [],
      currentDiagram: diagram,
      validation: null,
      otherDiagrams: [],
      recentMessages: [],
      endpoints: ['GET /api/vehiculos/contar — Contar VEHICULO [aceptado]'],
      question: { author: 'Valeria Pérez', diagramName: 'Taller', content: 'recomendame endpoints' },
      contextBudget: 20_000,
    });
    const [system, user] = context.messages;

    expect(system.content).toContain('"endpoints": []');
    expect(system.content).toContain('FILTER_BY_FIELD');
    expect(user.content).toContain('## Endpoints del backend');
    expect(user.content).toContain('GET /api/vehiculos/contar — Contar VEHICULO [aceptado]');
  });

  it('sin diagrama, la IA no sugiere endpoints', () => {
    const context = buildChatContext({
      project: { name: 'Taller', description: null },
      mode: 'PROPOSE',
      memory: [],
      currentDiagram: null,
      validation: null,
      otherDiagrams: [],
      recentMessages: [],
      question: { author: 'Valeria', diagramName: null, content: 'hola' },
      contextBudget: 20_000,
    });
    expect(context.messages[0].content).toContain('"endpoints" va siempre vacío');
    expect(context.messages[1].content).not.toContain('## Endpoints del backend');
  });
});

describe('modo desarrollador', () => {
  it('actúa como desarrollador senior, propone cambios y sugiere endpoints por iniciativa propia', () => {
    const prompt = chatInstructions('Taller', 'DEVELOP', true);
    expect(prompt).toContain('desarrollador senior');
    expect(prompt).toContain('el equipo verá una tarjeta para aplicarlos o descartarlos');
    expect(prompt).toContain('no solo cuando te los pidan');
  });

  it('en los demás modos los endpoints se sugieren cuando vienen al caso', () => {
    const prompt = chatInstructions('Taller', 'PROPOSE', true);
    expect(prompt).not.toContain('desarrollador senior');
    expect(prompt).toContain('Cuando te pidan endpoints');
  });
});
