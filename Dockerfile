FROM node:22-bookworm-slim AS base

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install
RUN npm rebuild better-sqlite3 --ignore-scripts=false && node -e "require('better-sqlite3')"

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data/books /app/data/covers

EXPOSE 3000

CMD ["npm", "run", "start"]
