import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.guard.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { BrowserSubscription } from './push-store.js';
import { PushService } from './push.service.js';

/**
 * Notificaciones push: el navegador de cada usuario se suscribe aquí para
 * recibir los avisos de sus proyectos.
 */
@Controller('push')
@UseGuards(AuthGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('public-key')
  async publicKey(): Promise<{ public_key: string }> {
    return { public_key: await this.push.getPublicKey() };
  }

  @Post('subscribe')
  @HttpCode(HttpStatus.NO_CONTENT)
  async subscribe(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown): Promise<void> {
    await this.push.subscribe(user.id, parseSubscription(body));
  }

  @Post('unsubscribe')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unsubscribe(@CurrentUser() user: AuthenticatedUser, @Body() body: { endpoint?: unknown }): Promise<void> {
    if (typeof body?.endpoint !== 'string' || body.endpoint.length === 0) {
      throw new BadRequestException('Falta el endpoint de la suscripción.');
    }
    await this.push.unsubscribe(user.id, body.endpoint);
  }
}

function parseSubscription(body: unknown): BrowserSubscription {
  const sub = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;

  if (
    typeof endpoint !== 'string' ||
    !isPushServiceUrl(endpoint) ||
    endpoint.length > 2000 ||
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    p256dh.length > 200 ||
    auth.length > 100
  ) {
    throw new BadRequestException('La suscripción del navegador no es válida.');
  }
  return { endpoint, keys: { p256dh, auth } };
}

/**
 * El servidor hace POST a esa dirección en cada aviso, así que sólo se aceptan
 * los servicios de push de los navegadores: nadie puede hacer que el backend
 * llame a una dirección cualquiera.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge (Chromium), Opera, Android
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge antiguo / Windows
  /^web\.push\.apple\.com$/, // Safari
  /^[a-z0-9-]+\.push\.apple\.com$/,
];

function isPushServiceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}
