import { describe, expect, it, vi } from "vitest";
import {
  OrderService,
  type Actor,
  type OrderRepository,
  type OrderWithDetails,
} from "../src/modules/orders/order.service.js";
import type { OrderStatus } from "../src/modules/orders/order.schemas.js";

// Palier 2 : le cycle de vie d'une commande (PATCH /orders/:id/status), testé sur le service seul.

const alice: Actor = { id: 3, role: "CUSTOMER" };
const bob: Actor = { id: 4, role: "CUSTOMER" };
const staff: Actor = { id: 2, role: "STAFF" };

function order(status: OrderStatus): OrderWithDetails {
  return {
    id: 10,
    status,
    note: null,
    totalCents: 400,
    createdAt: new Date(),
    updatedAt: new Date(),
    userId: alice.id,
    user: { id: alice.id, name: "Alice" },
    items: [{ dishId: 1, quantity: 1, unitPriceCents: 400, dish: { name: "Frites" } }],
  };
}

// Un faux repository qui contient UNE commande au statut donné
function serviceWith(status: OrderStatus) {
  const repo: OrderRepository = {
    create: vi.fn(),
    findById: vi.fn(async () => order(status)),
    list: vi.fn(async () => ({ items: [], total: 0 })),
    changeStatus: vi.fn(async (_id: number, _from: OrderStatus, to: OrderStatus) => order(to)),
  };
  return { repo, service: new OrderService(repo, { findByIds: async () => [] }) };
}

describe("OrderService.updateStatus", () => {
  it("la cuisine fait avancer RECEIVED → PREPARING", async () => {
    const { repo, service } = serviceWith("RECEIVED");
    const result = await service.updateStatus(staff, 10, "PREPARING");
    expect(result.status).toBe("PREPARING");
    expect(repo.changeStatus).toHaveBeenCalledWith(10, "RECEIVED", "PREPARING");
  });

  it.each([
    ["RECEIVED", "READY"], // on saute la préparation
    ["RECEIVED", "RECEIVED"],
    ["PICKED_UP", "CANCELLED"], // déjà retirée
    ["CANCELLED", "PREPARING"],
  ] as const)("%s → %s est refusé (409 INVALID_TRANSITION)", async (from, to) => {
    const { repo, service } = serviceWith(from);
    await expect(service.updateStatus(staff, 10, to)).rejects.toMatchObject({ status: 409, code: "INVALID_TRANSITION" });
    expect(repo.changeStatus).not.toHaveBeenCalled();
  });

  it("un client annule SA commande RECEIVED", async () => {
    const { service } = serviceWith("RECEIVED");
    expect((await service.updateStatus(alice, 10, "CANCELLED")).status).toBe("CANCELLED");
  });

  it("un client ne peut pas faire avancer sa commande (403)", async () => {
    const { service } = serviceWith("RECEIVED");
    await expect(service.updateStatus(alice, 10, "PREPARING")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("un client ne peut plus annuler une commande en préparation (409)", async () => {
    const { service } = serviceWith("PREPARING");
    await expect(service.updateStatus(alice, 10, "CANCELLED")).rejects.toMatchObject({ status: 409 });
  });

  it("la commande d'un autre client → 404 (on ne révèle pas qu'elle existe)", async () => {
    const { service } = serviceWith("RECEIVED");
    await expect(service.updateStatus(bob, 10, "CANCELLED")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
