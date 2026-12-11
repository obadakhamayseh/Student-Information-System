# Multi-stage production Dockerfile for Next.js (standalone)
# Compatible with Render, Hugging Face Spaces (UID 1000, default port 7860), and any Docker host.

FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Install dependencies
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 2. Build the application
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. Minimal production runner (non-root UID 1000:node for Hugging Face Spaces & security)
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=7860

# Copy standalone build and static assets owned by node (UID 1000 / GID 1000)
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

RUN mkdir -p /app/.next/cache && chown -R node:node /app/.next

USER node

EXPOSE 7860

CMD ["node", "server.js"]
