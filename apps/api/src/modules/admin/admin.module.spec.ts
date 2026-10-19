import { AdminNotificationsController } from './controllers/admin-notifications.controller';
import { AdminModule } from './admin.module';
import { NotificationsModule } from '../notifications/notifications.module';

describe('AdminModule notifications wiring', () => {
  it('registers the Admin notifications controller with its provider module', () => {
    expect(Reflect.getMetadata('controllers', AdminModule)).toContain(AdminNotificationsController);
    expect(Reflect.getMetadata('imports', AdminModule)).toContain(NotificationsModule);
  });
});
