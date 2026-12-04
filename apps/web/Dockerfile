FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm@12.25.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile --filter @merklesync/web...

COPY packages/core packages/core
COPY apps/web apps/web

RUN pnpm --filter @merklesync/core build && pnpm --filter @merklesync/web build

FROM nginx:alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
