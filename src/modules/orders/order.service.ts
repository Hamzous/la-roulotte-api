import { AppError } from "../../shared/errors.js";
import type { Role } from "../../fourni/auth/index.js";
import type { EventBus } from "../../shared/event.js";
import type {
  CreateOrderInput,
  ListOrdersQuery,
  OrderStatus,
} from "./order.schemas.js";

export interface Actor {
  id: number;
  role: Role;
}

export interface DishSummary {
  id: number;
  name: string;
  priceCents: number;
  available: boolean;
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

export interface OrderRepository {
  create(data: CreateOrderRepoData): Promise<OrderWithDetails>;
  findById(id: number): Promise<OrderWithDetails | null>;
  list(
    filter: ListOrdersRepoFilter,
  ): Promise<{ items: OrderWithDetails[]; total: number }>;

  // Palier 2 : passe la commande de `from` à `to` (et remet le stock si `to` = CANCELLED).
  // Renvoie null si la commande n'était plus au statut `from` (modifiée entre-temps).
  changeStatus(id: number, from: OrderStatus, to: OrderStatus): Promise<OrderWithDetails | null>;
}

// Palier 2 : le cycle de vie d'une commande — depuis chaque statut, où peut-on aller ?
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RECEIVED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: [],
  CANCELLED: [],
};

function invalidTransition(from: OrderStatus, to: OrderStatus): AppError {
  return new AppError(409, "INVALID_TRANSITION", `Impossible de passer de ${from} à ${to}`);
}

export interface UnavailableDishIssue {
  dishId: number;
  reason: "NOT_FOUND" | "UNAVAILABLE";
}

function isStaffOrAdmin(role: Role): boolean {
  return role === "STAFF" || role === "ADMIN";
}

export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly dishes: DishLookup,
    private readonly eventBus?: EventBus,
  ) {}

  async createOrder(
    actor: Actor,
    input: CreateOrderInput,
  ): Promise<OrderWithDetails> {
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

    const created = await this.orders.create({
      userId: actor.id,
      note,
      totalCents,
      items: orderItems,
    });

    this.eventBus?.publish("order.created", created);

    return created;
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

  // Palier 2 : PATCH /orders/:id/status
  async updateStatus(actor: Actor, orderId: number, to: OrderStatus): Promise<OrderWithDetails> {
    // 404 si inexistante OU si c'est la commande d'un autre client (on ne révèle rien)
    const order = await this.getOrderById(actor, orderId);

    // Un client ne peut QUE annuler (403), et seulement tant que c'est RECEIVED (409)
    if (!isStaffOrAdmin(actor.role)) {
      if (to !== "CANCELLED") {
        throw new AppError(403, "FORBIDDEN", "Un client peut seulement annuler sa commande");
      }
      if (order.status !== "RECEIVED") throw invalidTransition(order.status, to);
    }

    if (!TRANSITIONS[order.status].includes(to)) throw invalidTransition(order.status, to);

    const updated = await this.orders.changeStatus(orderId, order.status, to);
    if (!updated) throw invalidTransition(order.status, to); // quelqu'un l'a modifiée entre-temps

    this.eventBus?.publish("order.updated", updated);

    return updated;
  }
}