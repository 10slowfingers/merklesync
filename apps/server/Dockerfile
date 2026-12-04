FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm@12.25.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/

RUN pnpm install --frozen-lockfile --filter @merklesync/server...

COPY packages/core packages/core
COPY apps/server apps/server

RUN pnpm --filter @merklesync/core build && pnpm --filter @merklesync/server build

FROM node:22-alpine AS runner
WORKDIR /app

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/server/node_modules ./apps/server/node_modules

RUN mkdir -p /app/apps/server/data

ENV NODE_ENV=production \
    PORT=3001 \
    DATA_PATH=/app/apps/server/data/server-state.json

EXPOSE 3001

HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/server/dist/index.js"]
