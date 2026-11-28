import type { Config } from "./config.js";
import { createAuth } from "./fourni/auth/index.js";
import { MenuController } from "./modules/menu/menu.controller.js";
import type { MenuRepository } from "./modules/menu/menu.repository.js";
import { MenuService } from "./modules/menu/menu.service.js";
import type { UserRepository } from "./modules/users/user.repository.js";
import { OrderController } from "./modules/orders/order.controller.js";
import { OrderService, type OrderRepository } from "./modules/orders/order.service.js";
import { EventBus } from "./shared/event.js";


export const eventBus = new EventBus();


// Tous les repositories dont l'application a besoin.
// En prod : les versions Prisma. En test : les versions en mémoire.
export type Repositories = {
  users: UserRepository;
  menu: MenuRepository; // la carte : catégories, allergènes, plats
  orders: OrderRepository;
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

    // Les commandes : le service a besoin des commandes ET de la carte (prix, dispo)
  const orderController = new OrderController(new OrderService(repos.orders, repos.menu));

  return { config, auth, menuController, orderController };
}

export type Container = ReturnType<typeof createContainer>;