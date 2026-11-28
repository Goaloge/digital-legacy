# --- Build-Stufe ---
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Build-Werkzeuge für native Module (better-sqlite3, argon2)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm install
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

# --- Laufzeit-Stufe ---
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/scripts ./scripts
COPY package.json ./

# Datenverzeichnis (wird als Volume gemountet)
RUN mkdir -p /data/uploads
VOLUME /data

EXPOSE 3000
CMD ["node", "dist/server.js"]
