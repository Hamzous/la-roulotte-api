import { Router } from "express";
import type { Auth } from "../../fourni/auth/index.js";
import type { OrderController } from "./order.controller.js";

export function createOrderRouter(
  controller: OrderController,
  auth: Auth,
): Router {
  const router = Router();

  router.use(auth.requireAuth);

  router.post("/orders", controller.create);
  router.get("/orders", controller.list);
  router.get("/orders/:id", controller.getById);

  return router;
}