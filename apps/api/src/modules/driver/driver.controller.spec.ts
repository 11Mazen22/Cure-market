import { GoneException } from '@nestjs/common';
import { DriverController } from './driver.controller';

describe('retired legacy driver lifecycle routes', () => {
  const ordersService = {
    acceptOrder: jest.fn(),
    rejectOrder: jest.fn(),
    markEnRouteToPickup: jest.fn(),
    markArrivedAtPharmacy: jest.fn(),
    markPickedUp: jest.fn(),
    markEnRouteToCustomer: jest.fn(),
    markArrivedAtCustomer: jest.fn(),
    completeDelivery: jest.fn(),
  };
  const controller = new DriverController(
    {} as never,
    {} as never,
    {} as never,
    ordersService as never,
    {} as never,
    {} as never,
  );

  it.each([
    ['accept', () => controller.acceptOrder()],
    ['reject', () => controller.rejectOrder()],
    ['en-route-pickup', () => controller.enRouteToPickup()],
    ['arrived-pharmacy', () => controller.arrivedPharmacy()],
    ['picked-up', () => controller.pickedUp()],
    ['en-route-customer', () => controller.enRouteToCustomer()],
    ['arrived-customer', () => controller.arrivedCustomer()],
    ['complete', () => controller.completeDelivery()],
  ])('%s returns 410 without invoking obsolete writes', (_route, invoke) => {
    try {
      invoke();
      throw new Error('Expected the retired route to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(GoneException);
      expect((error as GoneException).getStatus()).toBe(410);
    }
    for (const method of Object.values(ordersService)) {
      expect(method).not.toHaveBeenCalled();
    }
  });
});
