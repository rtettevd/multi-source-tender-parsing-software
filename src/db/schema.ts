import { pgTable, text, jsonb } from "drizzle-orm/pg-core";
import type { Item } from "../model";
export const entries = pgTable("entries", {
  id: text().primaryKey(),
  item: jsonb().$type<Item>().notNull(),
});
export const state = pgTable("state", {
  id: text().primaryKey(),
  value: jsonb().notNull(),
});
