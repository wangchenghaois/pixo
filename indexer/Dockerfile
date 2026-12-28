FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8787

WORKDIR /app

RUN npm install -g pnpm@11.24.0

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN pnpm build

EXPOSE 8787

# Pass configuration via container env vars (see .env.example); no .env file is required.
CMD ["node", "dist/index.js"]
