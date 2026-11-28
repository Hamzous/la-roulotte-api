import { describe, expect, it, vi } from "vitest";
import { AppError } from "../src/shared/errors.js";
import {
  OrderService,
  type Actor,
  type DishLookup,
  type OrderRepository,
  type OrderWithDetails,
} 
from "../src/modules/orders/order.service.js";
import { listOrdersQuerySchema } from "../src/modules/orders/order.schemas.js";

function makeOrder(overrides: Partial<OrderWithDetails> = {}): OrderWithDetails {
  return {
    id: 10,
    status: "RECEIVED",
    note: null,
    totalCents: 2300,
    createdAt: new Date("2026-11-26T12:00:00.000Z"),
    updatedAt: new Date("2026-11-26T12:00:00.000Z"),
    userId: 3,
    user: { id: 3, name: "Client" },
    items: [
      {
        dishId: 1,
        quantity: 2,
        unitPriceCents: 1150,
        dish: { name: "Burger" },
      },
    ],
    ...overrides,
  };
}

function makeRepos(options?: {
  dishes?: DishLookup["findByIds"];
  create?: OrderRepository["create"];
  findById?: OrderRepository["findById"];
  list?: OrderRepository["list"];
}) {
  const orderRepo: OrderRepository = {
    create: vi.fn(
      options?.create ?? (async () => makeOrder()),
    ),
    findById: vi.fn(
      options?.findById ?? (async () => null),
    ),
    list: vi.fn(
      options?.list ?? (async () => ({ items: [], total: 0 })),
    ),
    changeStatus: vi.fn(async () => null),
  };

  const dishLookup: DishLookup = {
    findByIds: vi.fn(
      options?.dishes ??
        (async () => [
          { id: 1, name: "Burger", priceCents: 1150, available: true },
          { id: 2, name: "Frites", priceCents: 400, available: true },
        ]),
    ),
  };

  return { orderRepo, dishLookup };
}

describe("OrderService", () => {
  const customer: Actor = { id: 3, role: "CUSTOMER" };
  const otherCustomer: Actor = { id: 99, role: "CUSTOMER" };
  const staff: Actor = { id: 2, role: "STAFF" };

  it("prend les prix dans la base, pas chez le client", async () => {
    const { orderRepo, dishLookup } = makeRepos({
      dishes: async () => [
        { id: 1, name: "Burger", priceCents: 1150, available: true },
        { id: 2, name: "Frites", priceCents: 400, available: true },
      ],
    });

    const service = new OrderService(orderRepo, dishLookup);

    await service.createOrder(customer, {
      items: [
        { dishId: 1, quantity: 2 },
        { dishId: 2, quantity: 1 },
      ],
      note: "sans oignons",
    });

    expect(orderRepo.create).toHaveBeenCalledTimes(1);
    expect(orderRepo.create).toHaveBeenCalledWith({
      userId: 3,
      note: "sans oignons",
      totalCents: 2700, // (1150 * 2) + (400 * 1)
      items: [
        { dishId: 1, quantity: 2, unitPriceCents: 1150 },
        { dishId: 2, quantity: 1, unitPriceCents: 400 },
      ],
    });
  });

  it("refuse avec 422 DISH_UNAVAILABLE si un plat est inexistant et un autre indisponible", async () => {
    const { orderRepo, dishLookup } = makeRepos({
      dishes: async () => [
        { id: 2, name: "Frites", priceCents: 400, available: false },
      ],
    });

    const service = new OrderService(orderRepo, dishLookup);

    let caught: unknown;
    try {
      await service.createOrder(customer, {
        items: [
          { dishId: 999, quantity: 1 }, // inexistant -> NOT_FOUND
          { dishId: 2, quantity: 2 }, // indisponible -> UNAVAILABLE
        ],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appErr = caught as AppError;
    expect(appErr.status).toBe(422);
    expect(appErr.code).toBe("DISH_UNAVAILABLE");
    expect(appErr.details).toEqual([
      { dishId: 999, reason: "NOT_FOUND" },
      { dishId: 2, reason: "UNAVAILABLE" },
    ]);
    expect(orderRepo.create).not.toHaveBeenCalled();
  });

  describe("getFor (accès par id et filtrage par rôle)", () => {
    it("renvoie 404 NOT_FOUND quand un client demande la commande d'un autre client", async () => {
      const ownedByCustomer3 = makeOrder({ id: 42, userId: 3 });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => ownedByCustomer3,
      });

      const service = new OrderService(orderRepo, dishLookup);

      await expect(service.getOrderById(otherCustomer, 42)).rejects.toMatchObject({
        status: 404,
        code: "NOT_FOUND",
      });
    });

    it("permet au STAFF de consulter la commande d'un client", async () => {
      const ownedByCustomer3 = makeOrder({ id: 42, userId: 3 });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => ownedByCustomer3,
      });

      const service = new OrderService(orderRepo, dishLookup);
      const result = await service.getOrderById(staff, 42);

      expect(result.id).toBe(42);
    });

    it("filtre par userId côté service lorsqu'un CUSTOMER liste ses commandes", async () => {
      const { orderRepo, dishLookup } = makeRepos();
      const service = new OrderService(orderRepo, dishLookup);
      const parsedQuery = listOrdersQuerySchema.parse({});

      await service.listOrders(customer, parsedQuery);

      expect(orderRepo.list).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 3,
          sort: "desc",
          skip: 0,
          take: 20,
        }),
      );
    });
  });
});