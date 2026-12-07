FROM node:22-alpine AS base
# Pinned: pnpm 11 rejects this lockfile under its stricter default install policies.
RUN corepack enable && corepack prepare pnpm@10.34.3 --activate

FROM base AS deps
WORKDIR /app
# The glob makes the lockfile optional: archives downloaded without it still build.
COPY package.json pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Fonts for the Telegram shift report image are read from disk at runtime.
COPY --from=builder --chown=nextjs:nodejs /app/assets ./assets
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
