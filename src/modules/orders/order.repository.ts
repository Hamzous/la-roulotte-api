import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { AppError } from "../../shared/errors.js";
import type { OrderStatus } from "./order.schemas.js";
import type {
  CreateOrderRepoData,
  ListOrdersRepoFilter,
  OrderRepository,
  OrderWithDetails,
} from "./order.service.js";

// Ce qu'on charge avec chaque commande : le client (id, nom) et les lignes avec le nom du plat.
const orderInclude = {
  user: { select: { id: true, name: true } },
  items: { include: { dish: { select: { name: true } } } },
} satisfies Prisma.OrderInclude;

export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // Palier 2 : stock + création dans UNE transaction → tout ou rien.
  async create(data: CreateOrderRepoData): Promise<OrderWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const outOfStock: { dishId: number; available: number }[] = [];

      for (const item of data.items) {
        const dish = await tx.dish.findUnique({ where: { id: item.dishId }, select: { stock: true } });
        if (dish?.stock == null) continue; // null = stock illimité

        // Décrément CONDITIONNEL et atomique : la base ne retire les portions que s'il en reste assez.
        // Deux commandes simultanées ne peuvent donc jamais vendre plus que le stock.
        const { count } = await tx.dish.updateMany({
          where: { id: item.dishId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (count === 0) outOfStock.push({ dishId: item.dishId, available: dish.stock });
      }

      // Lever une erreur DANS la transaction l'annule : aucun stock n'est consommé.
      if (outOfStock.length > 0) {
        throw new AppError(409, "OUT_OF_STOCK", "Stock insuffisant", outOfStock);
      }

      return tx.order.create({
        data: {
          userId: data.userId,
          note: data.note,
          totalCents: data.totalCents,
          items: { create: data.items }, // nested create : les lignes dans la même transaction
        },
        include: orderInclude,
      });
    });
  }

  findById(id: number): Promise<OrderWithDetails | null> {
    return this.prisma.order.findUnique({ where: { id }, include: orderInclude });
  }

  async list(filter: ListOrdersRepoFilter): Promise<{ items: OrderWithDetails[]; total: number }> {
    const where: Prisma.OrderWhereInput = {
      userId: filter.userId, // undefined (STAFF / ADMIN) = toutes les commandes
      status: filter.statuses?.length ? { in: filter.statuses } : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: filter.sort },
        skip: filter.skip,
        take: filter.take,
        include: orderInclude,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { items, total };
  }

  // Palier 2 : changement de statut (+ remise en stock si annulation) dans UNE transaction.
  async changeStatus(id: number, from: OrderStatus, to: OrderStatus): Promise<OrderWithDetails | null> {
    return this.prisma.$transaction(async (tx) => {
      // `status: from` dans le where : si quelqu'un a changé le statut entre-temps, rien n'est modifié
      const { count } = await tx.order.updateMany({ where: { id, status: from }, data: { status: to } });
      if (count === 0) return null;

      if (to === "CANCELLED") {
        const items = await tx.orderItem.findMany({ where: { orderId: id } });
        for (const item of items) {
          // On ne remet en stock que les plats à stock limité (stock non null)
          await tx.dish.updateMany({
            where: { id: item.dishId, stock: { not: null } },
            data: { stock: { increment: item.quantity } },
          });
        }
      }

      return tx.order.findUnique({ where: { id }, include: orderInclude });
    });
  }
}