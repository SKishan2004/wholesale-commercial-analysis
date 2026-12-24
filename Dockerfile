# Multi-stage production Dockerfile for Mobily Wholesale Commercial Analysis Platform
# NOTE: Template ready for IT/DevOps review — not deployed to cloud yet.

FROM node:20-alpine AS builder
WORKDIR /app

# Install server dependencies and generate Prisma client
COPY server/package*.json ./server/
COPY server/prisma ./server/prisma/
RUN cd server && npm ci && npx prisma generate

# Install client dependencies
COPY client/package*.json ./client/
RUN cd client && npm ci

# Copy application source and compile both server and client
COPY server ./server/
COPY client ./client/
RUN cd server && npm run build && cd ../client && npm run build

# Production runtime image
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000

RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=builder /app/server/package*.json ./server/
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/prisma ./server/prisma
COPY --from=builder /app/server/scripts ./server/scripts
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/server/storage/uploads /app/server/backups /app/server/dist/uploads \
    && chown -R appuser:appgroup /app

USER appuser
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/dist/server.js"]
