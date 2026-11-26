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

    return this.orders.create({
      userId: actor.id,
      note,
      totalCents,
      items: orderItems,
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
}