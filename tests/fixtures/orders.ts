import type { OrderRepository } from "../../src/modules/orders/order.service.js";

// Pour les tests qui ne touchent pas aux commandes : un faux repository vide
export const noOrders: OrderRepository = {
  create: async () => {
    throw new Error("non utilisé dans ces tests");
  },
  findById: async () => null,
  list: async () => ({ items: [], total: 0 }),
  changeStatus: async () => null,
};