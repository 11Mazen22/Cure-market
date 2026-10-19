import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FileUploadService } from '../driver/file-upload.service';
import { randomUUID } from 'node:crypto';

function addressText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const address = value as Record<string, unknown>;
  if (typeof address.formatted === 'string') return address.formatted;
  return [address.streetLine, address.street, address.buildingNumber, address.building, address.city]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(', ');
}

const LEGACY_STATUS_ALIASES: Record<string, string> = {
  processing: 'preparing',
  shipped: 'out_for_delivery',
  picked_up: 'out_for_delivery',
  confirmed: 'payment_approved',
  pending_payment: 'payment_pending',
};

function normalizeOrderStatus(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, '_');
  return LEGACY_STATUS_ALIASES[normalized] ?? normalized;
}

@Injectable()
export class AdminOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fileUploadService: FileUploadService,
  ) {}

  async listDrivers(page = 1, limit = 20, status?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const where = status ? { status: status as any } : {};
    const [total, drivers] = await this.prisma.$transaction([
      this.prisma.driverProfile.count({ where }),
      this.prisma.driverProfile.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
    ]);

    return {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
      drivers: await Promise.all(drivers.map((driver) => this.mapDriver(driver))),
    };
  }

  async getDriver(driverId: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { id: driverId },
      include: { user: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');
    return await this.mapDriver(driver);
  }

  async approveDriver(driverId: string, adminUserId?: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { id: driverId },
      include: { user: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.driverProfile.update({
        where: { id: driverId },
        data: {
          status: 'APPROVED',
          approvedAt: now,
          approvedBy: adminUserId ?? null,
          rejectionReason: null,
          updatedAt: now,
        },
      });

      // role flips to 'driver' once, on first approval, and is never reverted by
      // reject/suspend below -- client apps gate actual driver-screen access on
      // DriverProfile.status (APPROVED/ACTIVE), not on role alone, so role just
      // marks "this account has driver capability" while status is the live gate.
      await tx.profiles.update({
        where: { id: driver.userId },
        data: {
          status: 'Active',
          role: 'driver',
          updated_at: now,
        },
      });
    });

    return { success: true, message: 'Driver approved', driverId, status: 'APPROVED' };
  }

  async rejectDriver(driverId: string, reason?: string, adminUserId?: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { id: driverId },
      include: { user: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const now = new Date();
    const rejectionReason = reason?.trim() || 'Application did not meet platform requirements';

    await this.prisma.$transaction(async (tx) => {
      await tx.driverProfile.update({
        where: { id: driverId },
        data: {
          status: 'REJECTED',
          approvedAt: null,
          approvedBy: adminUserId ?? null,
          rejectionReason,
          updatedAt: now,
        },
      });

      await tx.profiles.update({
        where: { id: driver.userId },
        data: {
          status: 'Inactive',
          updated_at: now,
        },
      });
    });

    return { success: true, message: 'Driver rejected', driverId, status: 'REJECTED', reason: rejectionReason };
  }

  async suspendDriver(driverId: string, reason?: string, adminUserId?: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { id: driverId },
      include: { user: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const now = new Date();
    const suspensionReason = reason?.trim() || 'Administrative suspension';

    await this.prisma.$transaction(async (tx) => {
      await tx.driverProfile.update({
        where: { id: driverId },
        data: {
          status: 'SUSPENDED',
          rejectionReason: suspensionReason,
          updatedAt: now,
          approvedBy: adminUserId ?? null,
        },
      });

      await tx.profiles.update({
        where: { id: driver.userId },
        data: {
          status: 'Suspended',
          updated_at: now,
        },
      });
    });

    return { success: true, message: 'Driver suspended', driverId, status: 'SUSPENDED', reason: suspensionReason };
  }

  /** Admin-vouched driver creation -- just a user id. Skips the public
   * apply-and-vet queue entirely (status goes straight to APPROVED) for a
   * person the admin already knows and trusts directly, e.g. onboarding a
   * driver in person. vehicleType is the only DriverProfile column that's
   * actually NOT NULL at the DB level (confirmed live) so it gets a
   * placeholder here rather than one more thing the admin has to type --
   * plate/model/color/documents all stay nullable until the driver fills
   * them in from their own profile screen, same as the public apply flow. */
  async createDriver(userId: string, adminUserId?: string) {
    const user = await this.prisma.profiles.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const existing = await this.prisma.driverProfile.findUnique({ where: { userId } });
    if (existing) throw new ConflictException('This user already has a driver profile');

    const now = new Date();
    const driver = await this.prisma.$transaction(async (tx) => {
      const created = await tx.driverProfile.create({
        data: {
          userId,
          vehicleType: 'motorcycle',
          status: 'APPROVED',
          approvedAt: now,
          approvedBy: adminUserId ?? null,
        },
      });

      await tx.profiles.update({
        where: { id: userId },
        data: { status: 'Active', role: 'driver', updated_at: now },
      });

      return created;
    });

    return { success: true, message: 'Driver created', driverId: driver.id, status: 'APPROVED' };
  }

  async assignOrder(orderId: string, driverId?: string, adminUserId?: string) {
    if (!driverId) throw new BadRequestException('driverId is required');
    if (!adminUserId) throw new BadRequestException('Authenticated admin identity is required');

    const resolvedDriver = await this.prisma.driverProfile.findFirst({
      where: {
        OR: [{ id: driverId }, { userId: driverId }],
      },
      include: { user: true },
    });
    if (!resolvedDriver) throw new NotFoundException('Driver not found');

    const allowedDriverStatuses = ['APPROVED', 'ACTIVE'];
    if (!allowedDriverStatuses.includes(resolvedDriver.status)) {
      throw new ConflictException('Driver is not eligible to receive assignments');
    }

    const [result] = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('request.jwt.claim.sub', ${adminUserId}, true)`;
      return tx.$queryRaw<Array<{ status: string }>>`
        SELECT status::text AS status FROM public.manual_assign_driver(${orderId}::uuid, ${resolvedDriver.userId}::uuid)
      `;
    });

    return {
      success: true,
      message: 'Driver assigned successfully',
      orderId,
      driverId: resolvedDriver.userId,
      status: result.status,
    };
  }

  async updateOrderStatus(orderId: string, nextStatus?: string, adminUserId?: string, reason?: string) {
    if (!nextStatus) throw new BadRequestException('status is required');
    if (!adminUserId) throw new BadRequestException('Authenticated admin identity is required');

    const normalized = normalizeOrderStatus(nextStatus);
    const current = await this.prisma.orders.findUnique({ where: { id: orderId } });
    if (!current) throw new NotFoundException('Order not found');
    const from = current.status as string;
    const ordinaryTransitions: Record<string, string[]> = {
      pending: ['verification'],
      verification: ['payment_pending'],
      payment_approved: ['preparing'],
      preparing: ['ready'],
    };
    const override = normalized === 'out_for_delivery' && from === 'driver_accepted'
      ? 'admin_confirm_pickup_override'
      : normalized === 'delivered' && from === 'out_for_delivery'
        ? 'admin_complete_delivery_override' : null;
    if (normalized !== 'cancelled' && !override && !ordinaryTransitions[from]?.includes(normalized)) {
      throw new BadRequestException(`Unsupported manual transition from ${from} to ${normalized}`);
    }
    if ((override || normalized === 'cancelled') && (!reason || reason.trim().length < 12)) {
      throw new BadRequestException('A specific reason of at least 12 characters is required');
    }
    const [updated] = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('request.jwt.claim.sub', ${adminUserId}, true)`;
      if (override === 'admin_confirm_pickup_override') {
        return tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM public.admin_confirm_pickup_override(${orderId}::uuid, ${reason!.trim()})`;
      }
      if (override === 'admin_complete_delivery_override') {
        return tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM public.admin_complete_delivery_override(${orderId}::uuid, ${reason!.trim()})`;
      }
      if (normalized === 'cancelled') {
        await tx.$queryRaw`SELECT public.execute_order_cancellation(${orderId}::uuid, 'OTHER', ${reason!.trim()}, ${`admin-api-cancel-${orderId}-${randomUUID()}`})`;
        return tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM public.orders WHERE id = ${orderId}::uuid`;
      }
      return tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM public.transition_order(${orderId}::uuid, ${normalized})`;
    });

    return {
      success: true,
      message: 'Order status updated',
      orderId,
      from,
      to: updated.status,
    };
  }

  async listOrders(page = 1, limit = 20, status?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const where = status ? { status: normalizeOrderStatus(status) as any } : {};
    const [total, orders] = await this.prisma.$transaction([
      this.prisma.orders.count({ where }),
      this.prisma.orders.findMany({
        where,
        include: { order_items: true },
        orderBy: { created_at: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
    ]);

    return {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
      orders: orders.map((order) => ({
        id: order.id,
        external_ref: order.external_ref,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        customer_address: addressText(order.customer_address),
        customer_lat: order.customer_lat ? Number(order.customer_lat) : null,
        customer_lng: order.customer_lng ? Number(order.customer_lng) : null,
        status: order.status,
        assigned_driver_id: order.assigned_driver_id,
        subtotal: order.subtotal.toString(),
        shipping_fee: order.shipping_fee.toString(),
        total: order.total.toString(),
        payment_method: order.payment_method,
        payment_status: order.payment_status,
        note: order.note,
        created_at: order.created_at,
        updated_at: order.updated_at,
        last_status_at: order.last_status_at,
        order_items: order.order_items.map((item) => ({
          ...item,
          id: item.id.toString(),
        })),
      })),
    };
  }

  async getStats() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const activeStatuses = ['driver_assigned', 'driver_accepted', 'out_for_delivery'] as any;

    const [activeDeliveries, todayDeliveries, revenue] = await this.prisma.$transaction([
      this.prisma.orders.count({ where: { status: { in: activeStatuses } } }),
      this.prisma.orders.count({ where: { status: 'delivered', updated_at: { gte: today } } }),
      this.prisma.orders.aggregate({
        where: { status: 'delivered', updated_at: { gte: today } },
        _sum: { total: true },
      }),
    ]);

    return {
      activeDeliveries,
      todayDeliveries,
      todayRevenue: revenue._sum.total?.toString() ?? '0',
    };
  }

  /** driver-documents is a private bucket (confirmed: storage.buckets.public
   * = false) -- the DB only ever stores the getPublicUrl()-shaped string
   * (see shopper-native's uploadDriverDocument), which 403s if fetched
   * directly. Admins reviewing an application need to actually see the
   * license/ID/vehicle/insurance photos, so every URL is resolved to a
   * short-lived signed URL here, once, server-side -- not left for the
   * admin frontend to guess at. */
  private async mapDriver(driver: any) {
    const [licensePhotoUrl, idPhotoUrl, vehiclePhotoUrl, insurancePhotoUrl] = await Promise.all([
      driver.licensePhotoUrl ? this.fileUploadService.getSignedUrl(driver.licensePhotoUrl) : null,
      driver.idPhotoUrl ? this.fileUploadService.getSignedUrl(driver.idPhotoUrl) : null,
      driver.vehiclePhotoUrl ? this.fileUploadService.getSignedUrl(driver.vehiclePhotoUrl) : null,
      driver.insurancePhotoUrl ? this.fileUploadService.getSignedUrl(driver.insurancePhotoUrl) : null,
    ]);

    return {
      id: driver.user.id,
      fullName: driver.user.full_name,
      email: driver.user.email,
      phone: driver.user.phone,
      role: driver.user.role,
      driverProfile: {
        id: driver.id,
        status: driver.status,
        vehicleType: driver.vehicleType,
        vehiclePlate: driver.vehiclePlate,
        vehicleModel: driver.vehicleModel,
        vehicleColor: driver.vehicleColor,
        rating: driver.rating.toString(),
        totalDeliveries: driver.totalDeliveries,
        totalEarnings: driver.totalEarnings.toString(),
        completionRate: driver.completionRate.toString(),
        licensePhotoUrl,
        idPhotoUrl,
        vehiclePhotoUrl,
        insurancePhotoUrl,
        rejectionReason: driver.rejectionReason,
        isOnline: driver.isOnline,
        currentLat: driver.currentLat,
        currentLng: driver.currentLng,
        lastLocationAt: driver.lastLocationAt,
      },
    };
  }
}
