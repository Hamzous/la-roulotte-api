import type { OrderStatus } from "./order.schemas.js";
import type { OrderWithDetails } from "./order.service.js";

export interface OrderItemDto {
  dishId: number;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface OrderDto {
  id: number;
  status: OrderStatus;
  note: string | null;
  totalCents: number;
  createdAt: string;
  updatedAt: string;
  customer: {
    id: number;
    name: string;
  };
  items: OrderItemDto[];
}

export function toOrderDto(order: OrderWithDetails): OrderDto {
  return {
    id: order.id,
    status: order.status,
    note: order.note,
    totalCents: order.totalCents,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    customer: {
      id: order.user.id,
      name: order.user.name,
    },
    items: order.items.map((item) => ({
      dishId: item.dishId,
      name: item.dish.name,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      lineTotalCents: item.unitPriceCents * item.quantity,
    })),
  };
}