import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { DriverModule } from '../driver/driver.module';
import { AdminAuthController } from './admin-auth.controller';
import { AdminOperationsController } from './admin-operations.controller';
import { AdminOperationsService } from './admin-operations.service';
import { AdminNotificationsController } from './controllers/admin-notifications.controller';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [AuthModule, PrismaModule, DriverModule, NotificationsModule],
  controllers: [AdminAuthController, AdminOperationsController, AdminNotificationsController],
  providers: [AdminOperationsService],
})
export class AdminModule {}
