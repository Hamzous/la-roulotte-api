import type { OrderDTO, OrderEventType } from "../../shared/event.js";

export interface AuthenticatedUser {
  id: string;
  role: string;
}

export class EventsService {
  public canReceiveEvent(
    user: AuthenticatedUser,
    eventType: OrderEventType,
    order: OrderDTO
  ): boolean {
    const normalizedRole = user.role.toUpperCase();
    const isStaffOrAdmin =
      normalizedRole === "STAFF" || normalizedRole === "ADMIN";

    if (eventType === "order.created") {
      return isStaffOrAdmin;
    }

    if (eventType === "order.updated") {
      if (isStaffOrAdmin) {
        return true;
      }
     const ownerId = order.userId;
      return typeof ownerId === "string" && ownerId === user.id;
    }

    return false;
  }

  public formatSseMessage(eventType: OrderEventType, order: OrderDTO): string {
    const singleLineJson = JSON.stringify(order);
    return `event: ${eventType}\ndata: ${singleLineJson}\n\n`;
  }
}