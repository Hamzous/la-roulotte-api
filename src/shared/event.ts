export type OrderEventType = "order.created" | "order.updated";

export interface OrderDTO {
  id: string;
  userId?: string;
  customerId?: string;
  status: string;
  [key: string]: unknown;
}

export interface OrderEventMap {
  "order.created": OrderDTO;
  "order.updated": OrderDTO;
}

export type OrderEventListener<T extends OrderEventType> = (
  payload: OrderEventMap[T]
) => void;

export class EventBus {
  private listeners: {
    [K in OrderEventType]: Set<OrderEventListener<K>>;
  } = {
    "order.created": new Set(),
    "order.updated": new Set(),
  };

  public subscribe<T extends OrderEventType>(
    event: T,
    listener: OrderEventListener<T>
  ): () => void {
    this.listeners[event].add(listener);

    return () => {
      this.listeners[event].delete(listener);
    };
  }

  public publish<T extends OrderEventType>(
    event: T,
    payload: OrderEventMap[T]
  ): void {
    for (const listener of this.listeners[event]) {
      listener(payload);
    }
  }
}