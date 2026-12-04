FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    NODE_NO_WARNINGS=1 \
    FORCE_HEADLESS=true \
    TZ=America/Bogota

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev \
    && npx playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm

COPY src ./src
COPY public ./public

RUN mkdir -p /app/data /app/data/snapshots /app/output

EXPOSE 3000

CMD ["node", "src/server.js"]
