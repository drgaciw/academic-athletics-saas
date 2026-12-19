import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  earlyAccess: true,
  schema: path.join('prisma', 'schema.prisma'),
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/aah',
  },
  migrate: {
    async url() {
      return process.env.DATABASE_URL ?? 'postgresql://localhost:5432/aah';
    },
  },
});
