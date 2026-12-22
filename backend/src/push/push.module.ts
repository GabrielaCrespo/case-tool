import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DiagramChangeNotifier } from './diagram-change-notifier.js';
import { PushController } from './push.controller.js';
import { PushService } from './push.service.js';

/**
 * Notificaciones push al equipo del proyecto: cambios en un diagrama, una
 * invitación a un proyecto y un backend que terminó de generarse.
 *
 * Es global para que los servicios que avisan (proyectos, generación) puedan
 * pedir PushService sin importar este módulo.
 */
@Global()
@Module({
  imports: [AuthModule],
  controllers: [PushController],
  providers: [PushService, DiagramChangeNotifier],
  exports: [PushService],
})
export class PushModule {}
