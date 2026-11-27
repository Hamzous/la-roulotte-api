import { describe, expect, it, vi } from "vitest";
import { AppError } from "../src/shared/errors.js";
import {
  OrderService,
  type Actor,
  type DishLookup,
  type OrderRepository,
  type OrderTransactionContext,
  type OrderWithDetails,
} from "../src/modules/orders/order.service.js";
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
  updateStatus?: OrderRepository["updateStatus"];
  txContext?: Partial<OrderTransactionContext>;
}) {
  const orderRepo: OrderRepository = {
    create: vi.fn(options?.create ?? (async () => makeOrder())),
    findById: vi.fn(options?.findById ?? (async () => null)),
    list: vi.fn(options?.list ?? (async () => ({ items: [], total: 0 }))),
    updateStatus: vi.fn(
      options?.updateStatus ??
        (async (_orderId, nextStatus) => makeOrder({ status: nextStatus })),
    ),
    runInTransaction: vi.fn(async (work) => {
      const tx: OrderTransactionContext = {
        createOrder: vi.fn(
          options?.txContext?.createOrder ??
            (options?.create ?? (async () => makeOrder())),
        ),
        updateOrderStatus: vi.fn(
          options?.txContext?.updateOrderStatus ??
            (options?.updateStatus ??
              (async (_orderId, nextStatus) =>
                makeOrder({ status: nextStatus }))),
        ),
        decrementDishStock: vi.fn(
          options?.txContext?.decrementDishStock ?? (async () => {}),
        ),
        incrementDishStock: vi.fn(
          options?.txContext?.incrementDishStock ?? (async () => {}),
        ),
      };
      return work(tx);
    }),
  };

  const dishLookup: DishLookup = {
    findByIds: vi.fn(
      options?.dishes ??
        (async () => [
          {
            id: 1,
            name: "Burger",
            priceCents: 1150,
            available: true,
            stock: 10,
          },
          {
            id: 2,
            name: "Frites",
            priceCents: 400,
            available: true,
            stock: 10,
          },
        ]),
    ),
  };

  return { orderRepo, dishLookup };
}

describe("OrderService", () => {
  const customer: Actor = { id: 3, role: "CUSTOMER" };
  const otherCustomer: Actor = { id: 99, role: "CUSTOMER" };
  const staff: Actor = { id: 2, role: "STAFF" };
  const admin: Actor = { id: 1, role: "ADMIN" };

  it("prend les prix dans la base, pas chez le client", async () => {
    const decrementDishStock = vi.fn(async () => {});
    const createOrder = vi.fn(async () => makeOrder({ totalCents: 2700 }));

    const { orderRepo, dishLookup } = makeRepos({
      dishes: async () => [
        {
          id: 1,
          name: "Burger",
          priceCents: 1150,
          available: true,
          stock: 10,
        },
        {
          id: 2,
          name: "Frites",
          priceCents: 400,
          available: true,
          stock: 5,
        },
      ],
      txContext: {
        decrementDishStock,
        createOrder,
      },
    });

    const service = new OrderService(orderRepo, dishLookup);

    await service.createOrder(customer, {
      items: [
        { dishId: 1, quantity: 2 },
        { dishId: 2, quantity: 1 },
      ],
      note: "sans oignons",
    });

    expect(orderRepo.runInTransaction).toHaveBeenCalledTimes(1);
    expect(decrementDishStock).toHaveBeenCalledWith(1, 2);
    expect(decrementDishStock).toHaveBeenCalledWith(2, 1);
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith({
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
        {
          id: 2,
          name: "Frites",
          priceCents: 400,
          available: false,
          stock: 10,
        },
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
    expect(orderRepo.runInTransaction).not.toHaveBeenCalled();
  });

  it("refuse avec 409 OUT_OF_STOCK et details si le stock est insuffisant", async () => {
    const { orderRepo, dishLookup } = makeRepos({
      dishes: async () => [
        {
          id: 1,
          name: "Burger",
          priceCents: 1150,
          available: true,
          stock: 1,
        },
      ],
    });

    const service = new OrderService(orderRepo, dishLookup);

    let caught: unknown;
    try {
      await service.createOrder(customer, {
        items: [{ dishId: 1, quantity: 3 }],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appErr = caught as AppError;
    expect(appErr.status).toBe(409);
    expect(appErr.code).toBe("OUT_OF_STOCK");
    expect(appErr.details).toEqual([{ dishId: 1, available: 1 }]);
    expect(orderRepo.runInTransaction).not.toHaveBeenCalled();
  });

  describe("getFor (accès par id et filtrage par rôle)", () => {
    it("renvoie 404 NOT_FOUND quand un client demande la commande d'un autre client", async () => {
      const ownedByCustomer3 = makeOrder({ id: 42, userId: 3 });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => ownedByCustomer3,
      });

      const service = new OrderService(orderRepo, dishLookup);

      await expect(
        service.getOrderById(otherCustomer, 42),
      ).rejects.toMatchObject({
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

    it("ne filtre pas par userId lorsqu'un ADMIN ou STAFF liste les commandes", async () => {
      const { orderRepo, dishLookup } = makeRepos();
      const service = new OrderService(orderRepo, dishLookup);
      const parsedQuery = listOrdersQuerySchema.parse({});

      await service.listOrders(admin, parsedQuery);

      expect(orderRepo.list).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: undefined,
        }),
      );
    });
  });

  describe("updateOrderStatus (transitions, annulation et retour en stock)", () => {
    it("permet au STAFF de faire avancer RECEIVED -> PREPARING", async () => {
      const order = makeOrder({ id: 10, status: "RECEIVED" });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => order,
      });

      const service = new OrderService(orderRepo, dishLookup);
      const updated = await service.updateOrderStatus(staff, 10, "PREPARING");

      expect(updated.status).toBe("PREPARING");
      expect(orderRepo.updateStatus).toHaveBeenCalledWith(10, "PREPARING");
    });

    it("refuse avec 409 INVALID_TRANSITION une transition non autorisée", async () => {
      const order = makeOrder({ id: 10, status: "RECEIVED" });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => order,
      });

      const service = new OrderService(orderRepo, dishLookup);

      await expect(
        service.updateOrderStatus(staff, 10, "READY"),
      ).rejects.toMatchObject({
        status: 409,
        code: "INVALID_TRANSITION",
      });
    });

    it("permet au CUSTOMER d'annuler une commande en RECEIVED et remet le stock en transaction", async () => {
      const incrementDishStock = vi.fn(async () => {});
      const updateOrderStatus = vi.fn(async () =>
        makeOrder({ id: 10, status: "CANCELLED" }),
      );
      const order = makeOrder({
        id: 10,
        userId: 3,
        status: "RECEIVED",
        items: [
          {
            dishId: 1,
            quantity: 2,
            unitPriceCents: 1150,
            dish: { name: "Burger" },
          },
        ],
      });

      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => order,
        txContext: {
          incrementDishStock,
          updateOrderStatus,
        },
      });

      const service = new OrderService(orderRepo, dishLookup);
      const result = await service.updateOrderStatus(customer, 10, "CANCELLED");

      expect(result.status).toBe("CANCELLED");
      expect(orderRepo.runInTransaction).toHaveBeenCalledTimes(1);
      expect(incrementDishStock).toHaveBeenCalledWith(1, 2);
      expect(updateOrderStatus).toHaveBeenCalledWith(10, "CANCELLED");
    });

    it("refuse qu'un CUSTOMER fasse avancer une commande vers PREPARING", async () => {
      const order = makeOrder({ id: 10, userId: 3, status: "RECEIVED" });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => order,
      });

      const service = new OrderService(orderRepo, dishLookup);

      await expect(
        service.updateOrderStatus(customer, 10, "PREPARING"),
      ).rejects.toMatchObject({
        status: 403,
      });
    });

    it("refuse qu'un CUSTOMER annule une commande qui n'est plus en RECEIVED", async () => {
      const order = makeOrder({ id: 10, userId: 3, status: "PREPARING" });
      const { orderRepo, dishLookup } = makeRepos({
        findById: async () => order,
      });

      const service = new OrderService(orderRepo, dishLookup);

      await expect(
        service.updateOrderStatus(customer, 10, "CANCELLED"),
      ).rejects.toMatchObject({
        status: 409,
        code: "INVALID_TRANSITION",
      });
    });
  });
});