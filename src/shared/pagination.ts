import { z } from "zod";

// Les paramètres de pagination communs à toutes les listes (?page=&pageSize=).
export const paginationQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
};

// Le format de page du contrat : { items, total, page, pageSize }.
export function toPage<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize };
}