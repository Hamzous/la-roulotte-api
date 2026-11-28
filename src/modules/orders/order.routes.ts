import { Router } from "express";
import { OrderController } from "./order.controller.js";
import { Auth } from "../../fourni/auth/auth.js";

export function createOrderRouter(controller: OrderController, auth: Auth): Router {
  const router = Router();

  router.post("/orders", auth.requireAuth, controller.create);
  router.get("/orders", auth.requireAuth, controller.list);
  router.get("/orders/:id", auth.requireAuth, controller.getById);
  router.patch("/orders/:id/status", auth.requireAuth, controller.updateStatus);

  return router;
}