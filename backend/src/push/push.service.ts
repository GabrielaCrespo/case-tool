import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { join, resolve } from 'node:path';
import webpush from 'web-push';
import { db } from '../prisma/db.js';
import type { BrowserSubscription, StoredSubscription } from './push-store.js';
import { PushStore } from './push-store.js';

/** Lo que muestra el navegador. `url` es a dónde lleva tocar el aviso. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** Avisos con la misma etiqueta se reemplazan en lugar de amontonarse. */
  tag?: string;
}

/**
 * Notificaciones push del navegador (Web Push).
 *
 * Llegan aunque la pestaña del editor esté cerrada: las entrega el servicio de
 * push del navegador (el de Chrome, Firefox o Edge) y las muestra el service
 * worker del editor.
 *
 * Nada de lo que hace este servicio puede romper la acción que lo dispara:
 * cada envío va sin await por parte de quien lo llama y cualquier fallo se
 * queda en el log.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);

  private readonly store = new PushStore(
    resolve(
      process.env.PUSH_STORE_FILE ??
        join(process.env.GENERATED_DIR ?? join(process.cwd(), 'generated'), '.push-store.json'),
    ),
  );

  private publicKey: string | null = null;
  private ready: Promise<void> | null = null;

  onModuleInit(): void {
    // Se prepara en segundo plano: el arranque del backend no espera por esto.
    void this.init().catch((error: unknown) => {
      this.logger.warn(`Las notificaciones push quedan desactivadas: ${String(error)}`);
    });
  }

  /**
   * Carga las suscripciones y las claves VAPID. Las claves salen de las
   * variables de entorno si están; si no, se generan una vez y se guardan, de
   * modo que funciona sin configurar nada.
   */
  private init(): Promise<void> {
    this.ready ??= (async () => {
      await this.store.load();

      const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
      const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
      let keys = envPublic && envPrivate ? { publicKey: envPublic, privateKey: envPrivate } : this.store.vapid;

      if (!keys) {
        keys = webpush.generateVAPIDKeys();
        await this.store.setVapid(keys);
      }

      const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:notificaciones@case-tool.local';
      webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
      this.publicKey = keys.publicKey;
    })();
    return this.ready;
  }

  /** La clave pública que el navegador necesita para suscribirse. */
  async getPublicKey(): Promise<string> {
    await this.init();
    return this.publicKey!;
  }

  async subscribe(userId: string, subscription: BrowserSubscription): Promise<void> {
    await this.init();
    await this.store.upsert(userId, subscription);
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.init();
    await this.store.remove([endpoint], userId);
  }

  /** Avisa a unas personas concretas. Nunca lanza. */
  async notifyUsers(userIds: Iterable<string>, message: PushMessage): Promise<void> {
    try {
      await this.init();
      const targets = this.store.forUsers(userIds);
      if (targets.length === 0) return;

      const payload = JSON.stringify(message);
      const expired: string[] = [];

      await Promise.all(
        targets.map((sub) => this.send(sub, payload).then((ok) => ok || expired.push(sub.endpoint))),
      );

      if (expired.length > 0) {
        await this.store.remove(expired);
      }
    } catch (error) {
      this.logger.warn(`No se pudo enviar una notificación push: ${String(error)}`);
    }
  }

  /** Avisa a todo el equipo de un proyecto (propietario e invitados). */
  async notifyProject(projectId: string, message: PushMessage, exceptUserId?: string): Promise<void> {
    try {
      const members = await this.projectMemberIds(projectId);
      if (exceptUserId) members.delete(exceptUserId);
      await this.notifyUsers(members, message);
    } catch (error) {
      this.logger.warn(`No se pudo avisar al equipo del proyecto ${projectId}: ${String(error)}`);
    }
  }

  async projectMemberIds(projectId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    const project = await db.orm.public.Projects.select('ownerId').first({ id: projectId });
    if (project) ids.add(project.ownerId);

    const members = await db.orm.public.ProjectMembers.select('userId').where({ projectId }).all();
    for (const member of members) ids.add(member.userId);
    return ids;
  }

  async userName(userId: string): Promise<string> {
    const user = await db.orm.public.Users.select('fullName').first({ id: userId });
    return user?.fullName ?? 'Alguien';
  }

  /** false si la suscripción ya no existe y hay que olvidarla. */
  private async send(sub: StoredSubscription, payload: string): Promise<boolean> {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 60 * 60 * 24 });
      return true;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        return false;
      }
      this.logger.warn(`El servicio de push rechazó un aviso (${status ?? 'sin respuesta'}).`);
      return true;
    }
  }
}
