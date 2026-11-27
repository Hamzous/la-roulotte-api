import { AppError } from "../../shared/errors.js";
import type { Role } from "../../fourni/auth/index.js";
import type {
  CreateOrderInput,
  ListOrdersQuery,
  OrderStatus,
} from "./order.schemas.js";

export interface Actor {
  id: number;
  role: Role;
}

// Ajout de `stock` pour vérifier et mettre à jour les portions disponibles
export interface DishSummary {
  id: number;
  name: string;
  priceCents: number;
  available: boolean;
  stock: number;
}

export interface DishLookup {
  findByIds(ids: number[]): Promise<DishSummary[]>;
}

export interface OrderItemDetail {
  dishId: number;
  quantity: number;
  unitPriceCents: number;
  dish: {
    name: string;
  };
}

export interface OrderWithDetails {
  id: number;
  status: OrderStatus;
  note: string | null;
  totalCents: number;
  createdAt: Date;
  updatedAt: Date;
  userId: number;
  user: {
    id: number;
    name: string;
  };
  items: OrderItemDetail[];
}

export interface CreateOrderRepoData {
  userId: number;
  note: string | null;
  totalCents: number;
  items: Array<{
    dishId: number;
    quantity: number;
    unitPriceCents: number;
  }>;
}

export interface ListOrdersRepoFilter {
  userId?: number;
  statuses?: OrderStatus[];
  sort: "asc" | "desc";
  skip: number;
  take: number;
}

// Détail renvoyé en 409 OUT_OF_STOCK quand un plat manque de stock
export interface OutOfStockDetail {
  dishId: number;
  available: number;
}

// Interface transactionnelle passée aux opérations atomiques (création + stock, annulation + stock)
export interface OrderTransactionContext {
  createOrder(data: CreateOrderRepoData): Promise<OrderWithDetails>;
  updateOrderStatus(
    orderId: number,
    nextStatus: OrderStatus,
  ): Promise<OrderWithDetails>;
  decrementDishStock(dishId: number, quantity: number): Promise<void>;
  incrementDishStock(dishId: number, quantity: number): Promise<void>;
}

export interface OrderRepository {
  create(data: CreateOrderRepoData): Promise<OrderWithDetails>;
  findById(id: number): Promise<OrderWithDetails | null>;
  list(
    filter: ListOrdersRepoFilter,
  ): Promise<{ items: OrderWithDetails[]; total: number }>;
  updateStatus(
    orderId: number,
    nextStatus: OrderStatus,
  ): Promise<OrderWithDetails>;
  // Exécute un ensemble d'écritures dans une transaction unique
  runInTransaction<T>(
    work: (tx: OrderTransactionContext) => Promise<T>,
  ): Promise<T>;
}

export interface UnavailableDishIssue {
  dishId: number;
  reason: "NOT_FOUND" | "UNAVAILABLE";
}

// Transitions normales autorisées d'une commande
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RECEIVED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY"],
  READY: ["PICKED_UP"],
  PICKED_UP: [],
  CANCELLED: [],
};

function isStaffOrAdmin(role: Role): boolean {
  return role === "STAFF" || role === "ADMIN";
}

export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly dishes: DishLookup,
  ) {}

  async createOrder(
    actor: Actor,
    input: CreateOrderInput,
  ): Promise<OrderWithDetails> {
    // 1. Récupère les plats demandés en base et vérifie existence + disponibilité
    const requestedIds = input.items.map((item) => item.dishId);
    const foundDishes = await this.dishes.findByIds(requestedIds);
    const dishById = new Map<number, DishSummary>(
      foundDishes.map((d) => [d.id, d]),
    );

    const issues: UnavailableDishIssue[] = [];
    for (const item of input.items) {
      const dish = dishById.get(item.dishId);
      if (!dish) {
        issues.push({ dishId: item.dishId, reason: "NOT_FOUND" });
      } else if (!dish.available) {
        issues.push({ dishId: item.dishId, reason: "UNAVAILABLE" });
      }
    }

    if (issues.length > 0) {
      throw new AppError(
        422,
        "DISH_UNAVAILABLE",
        "Un ou plusieurs plats sont indisponibles ou introuvables",
        issues,
      );
    }

    // 2. Vérifie le stock disponible pour chaque plat demandé (409 OUT_OF_STOCK)
    const outOfStockDetails: OutOfStockDetail[] = [];
    for (const item of input.items) {
      const dish = dishById.get(item.dishId)!;
      if (dish.stock < item.quantity) {
        outOfStockDetails.push({
          dishId: item.dishId,
          available: dish.stock,
        });
      }
    }

    if (outOfStockDetails.length > 0) {
      throw new AppError(
        409,
        "OUT_OF_STOCK",
        "Stock insuffisant pour un ou plusieurs plats",
        outOfStockDetails,
      );
    }

    // 3. Calcule le prix total côté serveur à partir des prix en base
    let totalCents = 0;
    const orderItems = input.items.map((item) => {
      const dish = dishById.get(item.dishId)!;
      const unitPriceCents = dish.priceCents;
      totalCents += unitPriceCents * item.quantity;
      return {
        dishId: item.dishId,
        quantity: item.quantity,
        unitPriceCents,
      };
    });

    const note = input.note && input.note.length > 0 ? input.note : null;

    // 4. Baisse le stock et crée la commande dans une même transaction
    return this.orders.runInTransaction(async (tx) => {
      for (const item of orderItems) {
        await tx.decrementDishStock(item.dishId, item.quantity);
      }

      return tx.createOrder({
        userId: actor.id,
        note,
        totalCents,
        items: orderItems,
      });
    });
  }

  async listOrders(
    actor: Actor,
    query: ListOrdersQuery,
  ): Promise<{ items: OrderWithDetails[]; total: number }> {
    const filter: ListOrdersRepoFilter = {
      statuses: query.status,
      sort: query.sort === "createdAt" ? "asc" : "desc",
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    };

    // STAFF et ADMIN voient toutes les commandes ; CUSTOMER ne voit que les siennes
    if (!isStaffOrAdmin(actor.role)) {
      filter.userId = actor.id;
    }

    return this.orders.list(filter);
  }

  async getOrderById(actor: Actor, orderId: number): Promise<OrderWithDetails> {
    const order = await this.orders.findById(orderId);

    if (!order) {
      throw new AppError(404, "NOT_FOUND", "Commande introuvable");
    }

    if (!isStaffOrAdmin(actor.role) && order.userId !== actor.id) {
      throw new AppError(404, "NOT_FOUND", "Commande introuvable");
    }

    return order;
  }

  async updateOrderStatus(
    actor: Actor,
    orderId: number,
    nextStatus: OrderStatus,
  ): Promise<OrderWithDetails> {
    // 1. Vérifie que la commande existe
    const order = await this.orders.findById(orderId);
    if (!order) {
      throw new AppError(404, "NOT_FOUND", "Commande introuvable");
    }

    // 2. Règles spécifiques au rôle CUSTOMER
    if (!isStaffOrAdmin(actor.role)) {
      if (order.userId !== actor.id) {
        throw new AppError(404, "NOT_FOUND", "Commande introuvable");
      }

      // Un CUSTOMER ne peut qu'annuler (CANCELLED), et uniquement depuis RECEIVED
      if (nextStatus !== "CANCELLED") {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Un client ne peut pas faire avancer le statut d'une commande",
        );
      }

      if (order.status !== "RECEIVED") {
        throw new AppError(
          409,
          "INVALID_TRANSITION",
          "Une commande ne peut être annulée que tant qu'elle est en RECEIVED",
        );
      }
    }

    // 3. Vérifie que la transition de statut est autorisée
    const allowedNext = ALLOWED_TRANSITIONS[order.status] ?? [];
    if (!allowedNext.includes(nextStatus)) {
      throw new AppError(
        409,
        "INVALID_TRANSITION",
        `Transition interdite de ${order.status} vers ${nextStatus}`,
      );
    }

    // 4. Si annulation : met à jour le statut et remet les portions en stock en transaction
    if (nextStatus === "CANCELLED") {
      return this.orders.runInTransaction(async (tx) => {
        for (const item of order.items) {
          await tx.incrementDishStock(item.dishId, item.quantity);
        }

        return tx.updateOrderStatus(order.id, "CANCELLED");
      });
    }

    // 5. Sinon (RECEIVED -> PREPARING -> READY -> PICKED_UP) : mise à jour du statut
    return this.orders.updateStatus(order.id, nextStatus);
  }
}