import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";

// Singleton : UN SEUL PrismaClient pour toute l'application.
// Chaque PrismaClient ouvre sa propre connexion à la base :
// en créer un par requête ou par repository gaspillerait des ressources.
let prisma: PrismaClient | undefined;

export function getPrisma(databaseUrl: string): PrismaClient {
  if (!prisma) {
    // Prisma 7 passe par un "adapter" : ici, le pilote SQLite better-sqlite3
    const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
    prisma = new PrismaClient({ adapter });
  }
  return prisma;
}