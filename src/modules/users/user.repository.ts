import type { AuthUserStore, Role, StoredUser } from "../../fourni/auth/index.js";

// L'interface (DAO) : notre repository respecte ce que le module auth attend (AuthUserStore).
// C'est un Adapter : il adapte NOTRE stockage à l'interface du module fourni.
export interface UserRepository extends AuthUserStore {}

// Implémentation en mémoire : pour les tests, et en attendant Prisma.
export class InMemoryUserRepository implements UserRepository {
  private users: (StoredUser & { createdAt: Date })[] = [];
  private nextId = 1;

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findById(id: number) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async create(data: { email: string; name: string; passwordHash: string; role: Role }) {
    const user = { id: this.nextId++, ...data, createdAt: new Date() };
    this.users.push(user);
    return user;
  }
}