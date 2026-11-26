import type { AuthUserStore, Role, StoredUser } from "../../fourni/auth/index.js";
import type { PrismaClient } from "../../generated/prisma/client.js";

// L'interface (DAO) : ce que le reste de l'application connaît.
// Elle reprend exactement ce que le module auth attend (AuthUserStore) : c'est un Adapter.
export interface UserRepository extends AuthUserStore {}

type NewUser = { email: string; name: string; passwordHash: string; role: Role };

// ─── Implémentation en mémoire : pour les tests (aucune base) ───
export class InMemoryUserRepository implements UserRepository {
  private users: (StoredUser & { createdAt: Date })[] = [];
  private nextId = 1;

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findById(id: number) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async create(data: NewUser) {
    const user = { id: this.nextId++, ...data, createdAt: new Date() };
    this.users.push(user);
    return user;
  }
}

// ─── Implémentation Prisma : la SEULE qui parle à la base ───
export class PrismaUserRepository implements UserRepository {
  // Le PrismaClient est INJECTÉ (reçu en paramètre), pas créé ici
  constructor(private readonly prisma: PrismaClient) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: number) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  create(data: NewUser) {
    return this.prisma.user.create({ data });
  }
}