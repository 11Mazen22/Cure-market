import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../../prisma/prisma.service";

export const CreateBranchSchema = z
  .object({
    nameAr: z.string().trim().min(1).max(200),
    nameEn: z.string().trim().min(1).max(200),
    governorate: z.string().trim().min(1).max(120),
    area: z.string().trim().min(1).max(120),
    address: z.string().trim().max(500).nullable().optional(),
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    mapEmbedSrc: z.string().trim().max(2000).nullable().optional(),
    loadFactor: z.number().finite().min(0).max(100).nullable().optional(),
    isActive: z.boolean().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const UpdateBranchSchema = CreateBranchSchema.partial().strict();

export type CreateBranchInput = z.infer<typeof CreateBranchSchema>;
export type UpdateBranchInput = z.infer<typeof UpdateBranchSchema>;

@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async listBranches() {
    return this.prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { nameEn: "asc" },
    });
  }

  async adminListBranches(page: number, limit: number) {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 20;
    const skip = (safePage - 1) * safeLimit;
    const [items, total] = await Promise.all([
      this.prisma.branch.findMany({
        skip,
        take: safeLimit,
        orderBy: { nameEn: "asc" },
      }),
      this.prisma.branch.count(),
    ]);

    return {
      data: items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  async getBranch(id: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      include: { zones: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    return branch;
  }

  async createBranch(raw: unknown) {
    const parsed = CreateBranchSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join("; "));
    }
    return this.prisma.branch.create({
      data: parsed.data,
    });
  }

  async updateBranch(id: string, raw: unknown) {
    const parsed = UpdateBranchSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join("; "));
    }
    if (Object.keys(parsed.data).length === 0) {
      throw new BadRequestException("At least one branch field must be provided for update");
    }
    return this.prisma.branch.update({
      where: { id },
      data: parsed.data,
    });
  }
}
