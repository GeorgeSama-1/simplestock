import type { DatabaseManager } from '../db/database.ts';
import { ItemRepository } from './item.repository.ts';
import { LocationRepository } from './location.repository.ts';
import { MovementRepository } from './movement.repository.ts';
import { OrderRepository } from './order.repository.ts';
import { PartnerRepository } from './partner.repository.ts';
import { PaymentRepository } from './payment.repository.ts';
import { SettingsRepository } from './settings.repository.ts';

export interface Repositories {
  locations: LocationRepository;
  partners: PartnerRepository;
  items: ItemRepository;
  orders: OrderRepository;
  movements: MovementRepository;
  payments: PaymentRepository;
  settings: SettingsRepository;
}

export function createRepositories(dbManager: DatabaseManager): Repositories {
  return {
    locations: new LocationRepository(dbManager),
    partners: new PartnerRepository(dbManager),
    items: new ItemRepository(dbManager),
    orders: new OrderRepository(dbManager),
    movements: new MovementRepository(dbManager),
    payments: new PaymentRepository(dbManager),
    settings: new SettingsRepository(dbManager),
  };
}
