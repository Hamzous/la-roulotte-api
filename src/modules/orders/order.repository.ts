import type { PrismaClient } from "../../generated/prisma/client.js";
import type { OrderStatus } from "./order.schemas.js";
import type {
  CreateOrderRepoData,
  ListOrdersRepoFilter,
  OrderRepository,
  OrderWithDetails,
} from "./order.service.js";

const orderInclude = {
  user: {
    select: {
      id: true,
      name: true,
    },
  },
  items: {
    include: {
      dish: {
        select: {
          name: true,
        },
      },
    },
  },
} as const;

type OrderPrismaClient = PrismaClient & {
  order: {
    create(args: Record<string, unknown>): Promise<unknown>;
    findUnique(args: Record<string, unknown>): Promise<unknown>;
    findMany(args: Record<string, unknown>): Promise<unknown[]>;
    count(args: Record<string, unknown>): Promise<number>;
  };
};

export class PrismaOrderRepository implements OrderRepository {
  private readonly prisma: OrderPrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma as OrderPrismaClient;
  }

  async create(data: CreateOrderRepoData): Promise<OrderWithDetails> {
    const created = await this.prisma.order.create({
      data: {
        userId: data.userId,
        note: data.note,
        totalCents: data.totalCents,
        items: {
          create: data.items.map((item) => ({
            dishId: item.dishId,
            quantity: item.quantity,
            unitPriceCents: item.unitPriceCents,
          })),
        },
      },
      include: orderInclude,
    });

    return created as unknown as OrderWithDetails;
  }

  async findById(id: number): Promise<OrderWithDetails | null> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: orderInclude,
    });

    if (!order) {
      return null;
    }

    return order as unknown as OrderWithDetails;
  }

  async list(
    filter: ListOrdersRepoFilter,
  ): Promise<{ items: OrderWithDetails[]; total: number }> {
    const where: {
      userId?: number;
      status?: { in: OrderStatus[] };
    } = {};

    if (filter.userId !== undefined) {
      where.userId = filter.userId;
    }

    if (filter.statuses && filter.statuses.length > 0) {
      where.status = { in: filter.statuses };
    }

    const orderBy = { createdAt: filter.sort };

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy,
        skip: filter.skip,
        take: filter.take,
        include: orderInclude,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      items: items as unknown as OrderWithDetails[],
      total,
    };
  }
}