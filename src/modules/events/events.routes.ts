import { Router, type RequestHandler } from "express";
import type { EventBus } from "../../shared/event.js";
import { EventsController } from "./events.controller.js";
import { EventsService } from "./events.service.js";

export function eventsRouter(
  eventBus: EventBus,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const eventsService = new EventsService();
  const controller = new EventsController(eventBus, eventsService);

  router.get("/", requireAuth, controller.stream);

  return router;
}