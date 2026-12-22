import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Lo que el navegador entrega al suscribirse (PushSubscription.toJSON()). */
export interface BrowserSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Una suscripción, atada al usuario que la activó en ese navegador. */
export interface StoredSubscription extends BrowserSubscription {
  user_id: string;
  created_at: string;
}

/** Claves VAPID: con ellas el servidor firma cada aviso. */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

interface StoreFile {
  vapid?: VapidKeys;
  subscriptions: StoredSubscription[];
}

/**
 * Las suscripciones a notificaciones push, en un archivo JSON.
 *
 * Van a un archivo y no a la base a propósito: así no hace falta ninguna
 * migración para tenerlas, y una suscripción perdida no es grave —el editor la
 * vuelve a registrar sola la próxima vez que se abre—. En el despliegue el
 * archivo queda en el volumen de los proyectos generados, que sobrevive a
 * reconstruir la imagen.
 */
export class PushStore {
  private data: StoreFile = { subscriptions: [] };
  private loaded = false;
  /** Las escrituras van en fila para que dos no se pisen. */
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as Partial<StoreFile>;
      this.data = {
        vapid: parsed.vapid,
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      };
    } catch {
      // Todavía no existe (o está dañado): se empieza de cero.
      this.data = { subscriptions: [] };
    }
    this.loaded = true;
  }

  get vapid(): VapidKeys | undefined {
    return this.data.vapid;
  }

  async setVapid(keys: VapidKeys): Promise<void> {
    this.data.vapid = keys;
    await this.save();
  }

  forUsers(userIds: Iterable<string>): StoredSubscription[] {
    const wanted = new Set(userIds);
    return this.data.subscriptions.filter((sub) => wanted.has(sub.user_id));
  }

  /** Un navegador tiene una sola suscripción: si cambia de usuario, se reasigna. */
  async upsert(userId: string, subscription: BrowserSubscription): Promise<void> {
    this.data.subscriptions = this.data.subscriptions.filter(
      (sub) => sub.endpoint !== subscription.endpoint,
    );
    this.data.subscriptions.push({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      user_id: userId,
      created_at: new Date().toISOString(),
    });
    await this.save();
  }

  async remove(endpoints: string[], userId?: string): Promise<void> {
    const gone = new Set(endpoints);
    const before = this.data.subscriptions.length;
    this.data.subscriptions = this.data.subscriptions.filter(
      (sub) => !gone.has(sub.endpoint) || (userId !== undefined && sub.user_id !== userId),
    );
    if (this.data.subscriptions.length !== before) {
      await this.save();
    }
  }

  private save(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        await mkdir(dirname(this.file), { recursive: true });
        // Primero a un temporal y luego se renombra: un corte a medias no deja
        // el archivo bueno a medio escribir.
        const temp = `${this.file}.tmp`;
        await writeFile(temp, snapshot, 'utf8');
        await rename(temp, this.file);
      });
    return this.writing;
  }
}
