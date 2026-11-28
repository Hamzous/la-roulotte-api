import type { Request, Response } from "express";
import { currentUser } from "../../fourni/auth/index.js";
import { toPage } from "../../shared/pagination.js";
import { toOrderDto } from "./order.dto.js";
import {
  createOrderBodySchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateStatusBodySchema,
} from "./order.schemas.js";
import type { OrderService } from "./order.service.js";

export class OrderController {
  constructor(private readonly service: OrderService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const actor = currentUser(req);
    const body = createOrderBodySchema.parse(req.body);
    const created = await this.service.createOrder(actor, body);

    res
      .status(201)
      .setHeader("Location", `/orders/${created.id}`)
      .json(toOrderDto(created));
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const actor = currentUser(req);
    const query = listOrdersQuerySchema.parse(req.query);
    const { items, total } = await this.service.listOrders(actor, query);

    res.status(200).json(
      toPage(
        items.map(toOrderDto),
        total,
        query.page,
        query.pageSize,
      ),
    );
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const actor = currentUser(req);
    const { id } = orderIdParamSchema.parse(req.params);
    const order = await this.service.getOrderById(actor, id);

    res.status(200).json(toOrderDto(order));
  };
  
  // Palier 2 : PATCH /orders/:id/status
  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const actor = currentUser(req);
    const { id } = orderIdParamSchema.parse(req.params);
    const { status } = updateStatusBodySchema.parse(req.body);
    const order = await this.service.updateStatus(actor, id, status);

    res.status(200).json(toOrderDto(order));
  };
}