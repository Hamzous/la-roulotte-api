import type { PrismaClient } from "../../generated/prisma/client.js";
import type { OrderStatus } from "./order.schemas.js";
import type {
  CreateOrderRepoData,
  ListOrdersRepoFilter,
  OrderRepository,
  OrderTransactionContext,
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

type OrderModelDelegate = {
  create(args: Record<string, unknown>): Promise<unknown>;
  findUnique(args: Record<string, unknown>): Promise<unknown>;
  findMany(args: Record<string, unknown>): Promise<unknown[]>;
  count(args: Record<string, unknown>): Promise<number>;
  update(args: Record<string, unknown>): Promise<unknown>;
};

type DishModelDelegate = {
  update(args: Record<string, unknown>): Promise<unknown>;
};

type OrderPrismaClient = PrismaClient & {
  order: OrderModelDelegate;
  dish: DishModelDelegate;
  $transaction<T>(fn: (tx: OrderPrismaClient) => Promise<T>): Promise<T>;
};

// Crée le contexte transactionnel à partir d'une instance ou transaction Prisma
function buildTransactionContext(db: OrderPrismaClient): OrderTransactionContext {
  return {
    createOrder: async (data: CreateOrderRepoData) => {
      const created = await db.order.create({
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
    },

    updateOrderStatus: async (orderId: number, nextStatus: OrderStatus) => {
      const updated = await db.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        include: orderInclude,
      });

      return updated as unknown as OrderWithDetails;
    },

    // Fait baisser le stock du plat lors de la création de commande
    decrementDishStock: async (dishId: number, quantity: number) => {
      await db.dish.update({
        where: { id: dishId },
        data: {
          stock: { decrement: quantity },
        },
      });
    },

    // Remet les portions en stock lors de l'annulation de commande
    incrementDishStock: async (dishId: number, quantity: number) => {
      await db.dish.update({
        where: { id: dishId },
        data: {
          stock: { increment: quantity },
        },
      });
    },
  };
}

export class PrismaOrderRepository implements OrderRepository {
  private readonly prisma: OrderPrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma as OrderPrismaClient;
  }

  async create(data: CreateOrderRepoData): Promise<OrderWithDetails> {
    return buildTransactionContext(this.prisma).createOrder(data);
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

  async updateStatus(
    orderId: number,
    nextStatus: OrderStatus,
  ): Promise<OrderWithDetails> {
    return buildTransactionContext(this.prisma).updateOrderStatus(
      orderId,
      nextStatus,
    );
  }

  // Exécute toutes les opérations dans une transaction Prisma unique
  async runInTransaction<T>(
    work: (tx: OrderTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const txContext = buildTransactionContext(tx as unknown as OrderPrismaClient);
      return work(txContext);
    });
  }
}