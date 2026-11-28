import { z } from "zod";
import { paginationQuery } from "../../shared/pagination.js";

export const ORDER_STATUSES = [
  "RECEIVED",
  "PREPARING",
  "READY",
  "PICKED_UP",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const orderItemInputSchema = z.strictObject({
  dishId: z.number().int().min(1),
  quantity: z.number().int().min(1).max(10),
});

export const createOrderBodySchema = z
  .strictObject({
    items: z.array(orderItemInputSchema).min(1).max(20),
    note: z.string().trim().max(200).optional(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<number>();
    for (let i = 0; i < data.items.length; i++) {
      const { dishId } = data.items[i]!;
      if (seen.has(dishId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Le plat ${dishId} apparaît plusieurs fois dans la commande`,
          path: ["items", i, "dishId"],
        });
      }
      seen.add(dishId);
    }
  });

const statusFilterSchema = z
  .string()
  .trim()
  .min(1)
  .transform((raw, ctx) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (parts.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Le filtre status ne peut pas être vide",
      });
      return z.NEVER;
    }

    const allowed = new Set<string>(ORDER_STATUSES);
    const invalid = parts.filter((p) => !allowed.has(p));
    if (invalid.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Statut(s) inconnu(s) : ${invalid.join(", ")}`,
      });
      return z.NEVER;
    }

    return parts as OrderStatus[];
  })
  .optional();

export const listOrdersQuerySchema = z.strictObject({
  ...paginationQuery,
  status: statusFilterSchema,
  sort: z.enum(["-createdAt", "createdAt"]).default("-createdAt"),
});

export const orderIdParamSchema = z.strictObject({
  id: z.coerce.number().int().positive(),
});

export type CreateOrderInput = z.infer<typeof createOrderBodySchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

// PATCH /orders/:id/status — palier 2
export const updateStatusBodySchema = z.strictObject({
  status: z.enum(ORDER_STATUSES),
});

export type UpdateStatusInput = z.infer<typeof updateStatusBodySchema>;