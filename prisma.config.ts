//il dit à Prisma où trouver le schéma, où ranger les migrations, 
// quelle commande lance le seed, et quelle base utiliser (lue dans .env).

import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});