import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Subscription } from 'rxjs';
import type { DiagramChange, DiagramChangeKind } from '../collaboration/collaboration-events.js';
import { DiagramEventsService } from '../collaboration/diagram-events.service.js';
import { db } from '../prisma/db.js';
import { PushService } from './push.service.js';

/**
 * Avisa por push al equipo cuando alguien modifica un diagrama.
 *
 * Escucha el mismo canal que usa la colaboración en tiempo real, así que no
 * hace falta tocar ningún servicio de edición. Mover una clase o escribir un
 * atributo genera muchos cambios seguidos: para no llenar el teléfono de
 * avisos, cada persona dispara como mucho uno por diagrama cada pocos
 * minutos, y todos usan la misma etiqueta, de modo que el nuevo reemplaza al
 * anterior.
 */
@Injectable()
export class DiagramChangeNotifier implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DiagramChangeNotifier.name);
  private subscription: Subscription | null = null;
  private readonly lastSent = new Map<string, number>();
  private readonly windowMs = Number(process.env.PUSH_DIAGRAM_WINDOW_MS ?? 3 * 60_000);

  constructor(
    private readonly diagramEvents: DiagramEventsService,
    private readonly push: PushService,
  ) {}

  onModuleInit(): void {
    this.subscription = this.diagramEvents.changes$.subscribe((change) => {
      void this.handle(change).catch((error: unknown) => {
        this.logger.warn(`No se pudo avisar del cambio en el diagrama: ${String(error)}`);
      });
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  private async handle(change: DiagramChange): Promise<void> {
    const key = `${change.diagram_id}:${change.actor_id}`;
    const now = Date.now();
    const deleted = change.kind === 'diagram.deleted';

    if (!deleted && now - (this.lastSent.get(key) ?? 0) < this.windowMs) {
      return;
    }
    this.lastSent.set(key, now);
    this.forgetOld(now);

    // En un borrado el diagrama ya no está: el nombre y el proyecto vienen en
    // lo que se difundió, si vienen; si no, no hay a quién avisar.
    const diagram = deleted
      ? readDiagram(change.payload)
      : await db.orm.public.Diagrams.select('projectId', 'name').first({ id: change.diagram_id });
    if (!diagram) return;

    const who = await this.push.userName(change.actor_id);

    await this.push.notifyProject(
      diagram.projectId,
      {
        title: deleted ? `Diagrama eliminado: ${diagram.name}` : `Cambios en «${diagram.name}»`,
        body: `${who} ${describe(change.kind)}.`,
        url: deleted ? `/proyectos/${diagram.projectId}` : `/diagramas/${change.diagram_id}`,
        tag: `diagram-${change.diagram_id}`,
      },
      change.actor_id,
    );
  }

  /** Que el mapa no crezca sin límite en un servidor que lleva días encendido. */
  private forgetOld(now: number): void {
    if (this.lastSent.size < 500) return;
    for (const [key, at] of this.lastSent) {
      if (now - at > this.windowMs) this.lastSent.delete(key);
    }
  }
}

function readDiagram(payload: unknown): { projectId: string; name: string } | null {
  const value = payload as { project_id?: unknown; name?: unknown } | null;
  if (typeof value?.project_id === 'string' && typeof value.name === 'string') {
    return { projectId: value.project_id, name: value.name };
  }
  return null;
}

function describe(kind: DiagramChangeKind): string {
  switch (kind) {
    case 'diagram.updated':
      return 'cambió los datos del diagrama';
    case 'diagram.deleted':
      return 'eliminó el diagrama';
    case 'class.created':
      return 'agregó una clase';
    case 'class.deleted':
      return 'eliminó una clase';
    case 'relationship.created':
      return 'agregó una relación';
    case 'relationship.deleted':
      return 'eliminó una relación';
    default:
      return 'está modificando el diagrama';
  }
}
