import type { Config } from "./config.js";
import { createAuth } from "./fourni/auth/index.js";
import { MenuController } from "./modules/menu/menu.controller.js";
import type { MenuRepository } from "./modules/menu/menu.repository.js";
import { MenuService } from "./modules/menu/menu.service.js";
import type { UserRepository } from "./modules/users/user.repository.js";

// Tous les repositories dont l'application a besoin.
// En prod : les versions Prisma. En test : les versions en mémoire.
export type Repositories = {
  users: UserRepository;
  menu: MenuRepository; // la carte : catégories, allergènes, plats
  // orders: ...   ← B
};

// Composition root : le SEUL endroit où on crée et assemble les objets.
export function createContainer(config: Config, repos: Repositories) {
  const auth = createAuth({
    users: repos.users,
    jwtSecret: config.JWT_SECRET,
    jwtExpiresIn: config.JWT_EXPIRES_IN,
  });

  // La carte : repository → service → controller
  const menuController = new MenuController(new MenuService(repos.menu));

  // plus tard : const orderService = new OrderService(repos.orders, repos.menu); etc.

  return { config, auth, menuController };
}

export type Container = ReturnType<typeof createContainer>;