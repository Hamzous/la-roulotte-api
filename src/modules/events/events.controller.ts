import type { Request, Response } from "express";
import { z } from "zod";
import type { EventBus, OrderDTO, OrderEventType } from "../../shared/event.js";
import { AppError } from "../../shared/errors.js";
import { EventsService, type AuthenticatedUser } from "./events.service.js";

const streamQuerySchema = z.object({}).passthrough();

export class EventsController {
  private static readonly PING_INTERVAL_MS = 25_000;

  constructor(
    private readonly eventBus: EventBus,
    private readonly eventsService: EventsService
  ) {}

  public stream = (req: Request, res: Response): void => {
    const parsed = streamQuerySchema.safeParse(req.query);
    if (!parsed.success) {
  throw new AppError(400, "VALIDATION_ERROR", "Paramètres invalides");
}

    const authUser = (req as Request & { user?: AuthenticatedUser }).user;
  if (!authUser) {
  throw new AppError(401, "UNAUTHORIZED", "Authentification requise");
}

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    const sendEvent = (eventType: OrderEventType, order: OrderDTO) => {
      if (!this.eventsService.canReceiveEvent(authUser, eventType, order)) {
        return;
      }
      if (!res.writableEnded) {
        res.write(this.eventsService.formatSseMessage(eventType, order));
      }
    };

    const unsubCreated = this.eventBus.subscribe("order.created", (order) => {
      sendEvent("order.created", order);
    });

    const unsubUpdated = this.eventBus.subscribe("order.updated", (order) => {
      sendEvent("order.updated", order);
    });

    const pingTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": ping\n\n");
      }
    }, EventsController.PING_INTERVAL_MS);

    const cleanup = () => {
      clearInterval(pingTimer);
      unsubCreated();
      unsubUpdated();
    };

    req.on("close", cleanup);
    res.on("close", cleanup);
  };
}