import type { Config } from "./config.js";
import { createAuth } from "./fourni/auth/index.js";
import type { UserRepository } from "./modules/users/user.repository.js";

// Tous les repositories dont l'application a besoin.
// En prod : les versions Prisma. En test : les versions en mémoire.
export type Repositories = {
  users: UserRepository;
  // dishes: ...   ← A
  // orders: ...   ← B
};

// Composition root : le SEUL endroit où on crée et assemble les objets.
export function createContainer(config: Config, repos: Repositories) {
  const auth = createAuth({
    users: repos.users,
    jwtSecret: config.JWT_SECRET,
    jwtExpiresIn: config.JWT_EXPIRES_IN,
  });

  // plus tard : const orderService = new OrderService(repos.orders, repos.dishes); etc.

  return { config, auth };
}

export type Container = ReturnType<typeof createContainer>;