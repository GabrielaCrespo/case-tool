import type { FullDiagramResponse } from '../diagrams/diagrams.service.js';
import { db } from '../prisma/db.js';
import type { EndpointSpec, StoredEndpoint } from './endpoint-proposals.js';
import { endpointKey, resolveEndpoint } from './endpoint-proposals.js';
import { readStoredProposal } from './proposal.js';

/**
 * Dónde están los endpoints que sugirió la IA: en las respuestas del chat que
 * se dieron desde un diagrama (chat_messages.proposed_actions.endpoints). No
 * hay una tabla aparte porque cada uno nace, se decide y se enseña en su
 * mensaje; aquí sólo se reúnen los de un diagrama.
 */

/** Todos los endpoints sugeridos para un diagrama, del más antiguo al más reciente. */
export async function endpointsOfDiagram(diagramId: string): Promise<StoredEndpoint[]> {
  const rows = await db.orm.public.ChatMessages.select('authorId', 'proposedActions', 'createdAt')
    .where({ diagramId })
    .orderBy((message) => message.createdAt.asc())
    .all();

  return rows
    .filter((row) => row.authorId === null)
    .flatMap((row) => readStoredProposal(row.proposedActions)?.endpoints ?? []);
}

/**
 * Los endpoints aceptados que el generador tiene que escribir.
 *
 * Se vuelven a comprobar contra el diagrama de este momento, porque entre que
 * se aceptaron y se genera alguien pudo renombrar o borrar la clase o el
 * atributo: los que ya no encajan no se generan y se dice por qué, en lugar de
 * romper la compilación. Si se aceptó dos veces el mismo, cuenta una.
 */
export async function acceptedEndpoints(
  diagram: FullDiagramResponse,
): Promise<{ specs: EndpointSpec[]; skipped: string[] }> {
  const specs: EndpointSpec[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();

  for (const endpoint of await endpointsOfDiagram(diagram.id)) {
    if (endpoint.status !== 'ACCEPTED') continue;

    const resolved = resolveEndpoint(endpoint.spec, diagram);
    if (!resolved.ok) {
      skipped.push(`GET ${endpoint.detail.path}: ${resolved.problem}`);
      continue;
    }
    const key = endpointKey(resolved.spec);
    if (seen.has(key)) continue;
    seen.add(key);
    specs.push(resolved.spec);
  }

  return { specs, skipped };
}
