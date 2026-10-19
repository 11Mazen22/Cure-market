import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BranchesService } from './branches.service';

/**
 * Regression tests for SEC-011 (mass-assignment allowlist + pagination bounds)
 * and the core Branch data-access surface used by BranchesController /
 * AdminBranchesController.
 *
 * The service exposes: listBranches(), adminListBranches(page, limit),
 * getBranch(id), createBranch(raw), updateBranch(id, raw).
 */
describe('BranchesService (SEC-011 Mass-Assignment & Pagination Hardening)', () => {
  const createMockPrisma = () => ({
    branch: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
  });

  const validCreatePayload = {
    nameAr: 'فرع وسط البلد',
    nameEn: 'Downtown Branch',
    governorate: 'Cairo',
    area: 'Downtown',
    address: '123 Main St',
    lat: 30.0444,
    lng: 31.2357,
    phone: '+201000000000',
  };

  describe('listBranches', () => {
    it('returns only active branches ordered by English name', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await service.listBranches();

      expect(prisma.branch.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        orderBy: { nameEn: 'asc' },
      });
    });
  });

  describe('adminListBranches (pagination bounds)', () => {
    it('clamps out-of-range page and limit values', async () => {
      const prisma = createMockPrisma();
      prisma.branch.count.mockResolvedValue(0);
      const service = new BranchesService(prisma as any);

      const result = await service.adminListBranches(0, 999);

      expect(prisma.branch.findMany).toHaveBeenCalledWith({
        skip: 0,
        take: 100,
        orderBy: { nameEn: 'asc' },
      });
      expect(result.page).toBe(1);
      expect(result.limit).toBe(100);
    });

    it('clamps negative and NaN inputs to safe defaults', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      const result = await service.adminListBranches(-5, Number.NaN);

      expect(prisma.branch.findMany).toHaveBeenCalledWith({
        skip: 0,
        take: 20,
        orderBy: { nameEn: 'asc' },
      });
      expect(result.page).toBe(1);
      expect(result.limit).toBe(20);
    });

    it('computes skip/take and totalPages for a valid page', async () => {
      const prisma = createMockPrisma();
      prisma.branch.count.mockResolvedValue(45);
      const service = new BranchesService(prisma as any);

      const result = await service.adminListBranches(3, 20);

      expect(prisma.branch.findMany).toHaveBeenCalledWith({
        skip: 40,
        take: 20,
        orderBy: { nameEn: 'asc' },
      });
      expect(result).toMatchObject({ total: 45, page: 3, limit: 20, totalPages: 3 });
    });
  });

  describe('createBranch', () => {
    it('rejects unknown mass-assignment fields (strict schema)', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await expect(
        service.createBranch({
          ...validCreatePayload,
          id: 'injected-id',
          created_at: '2020-01-01T00:00:00Z',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.branch.create).not.toHaveBeenCalled();
    });

    it('rejects payloads missing required fields', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await expect(
        service.createBranch({ nameEn: 'Incomplete Branch' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.branch.create).not.toHaveBeenCalled();
    });

    it('rejects out-of-range coordinates', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await expect(
        service.createBranch({ ...validCreatePayload, lat: 123, lng: 500 }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.branch.create).not.toHaveBeenCalled();
    });

    it('accepts and forwards only allowlisted fields to Prisma', async () => {
      const prisma = createMockPrisma();
      prisma.branch.create.mockImplementation(async ({ data }: any) => ({ id: 'branch-1', ...data }));
      const service = new BranchesService(prisma as any);

      const created = await service.createBranch({ ...validCreatePayload });

      expect(created).toMatchObject({
        nameEn: 'Downtown Branch',
        governorate: 'Cairo',
      });
      expect(prisma.branch.create).toHaveBeenCalledTimes(1);
      const forwarded = prisma.branch.create.mock.calls[0][0].data;
      expect(Object.keys(forwarded).sort()).toEqual(
        Object.keys(validCreatePayload).sort(),
      );
    });
  });

  describe('updateBranch', () => {
    it('rejects an empty update payload', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await expect(service.updateBranch('branch-1', {})).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('rejects unknown fields on update (no id/createdAt rewrites)', async () => {
      const prisma = createMockPrisma();
      const service = new BranchesService(prisma as any);

      await expect(
        service.updateBranch('branch-1', { id: 'injected-id', isActive: true }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('forwards a valid partial update', async () => {
      const prisma = createMockPrisma();
      prisma.branch.update.mockImplementation(async ({ data }: any) => ({ id: 'branch-1', ...data }));
      const service = new BranchesService(prisma as any);

      const updated = await service.updateBranch('branch-1', { isActive: false, phone: '+201000000000' });

      expect(updated).toMatchObject({ id: 'branch-1', isActive: false });
      expect(prisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'branch-1' },
        data: { isActive: false, phone: '+201000000000' },
      });
    });
  });

  describe('getBranch', () => {
    it('throws NotFoundException when the branch does not exist', async () => {
      const prisma = createMockPrisma();
      prisma.branch.findUnique.mockResolvedValue(null);
      const service = new BranchesService(prisma as any);

      await expect(service.getBranch('missing-branch')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns the branch with zones when found', async () => {
      const prisma = createMockPrisma();
      prisma.branch.findUnique.mockResolvedValue({ id: 'branch-1', zones: [] });
      const service = new BranchesService(prisma as any);

      const branch = await service.getBranch('branch-1');

      expect(branch).toEqual({ id: 'branch-1', zones: [] });
      expect(prisma.branch.findUnique).toHaveBeenCalledWith({
        where: { id: 'branch-1' },
        include: { zones: true },
      });
    });
  });
});
