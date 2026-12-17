FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY index.html vite.config.js ./
COPY src/ ./src/
COPY public/ ./public/
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app/backend
ENV NODE_ENV=production SERVE_FRONTEND=true EVIDENCE_DIRECTORY=/var/lib/forensight/evidence
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /var/lib/forensight/evidence && chown node:node /var/lib/forensight/evidence
COPY backend/server.js backend/auth.js backend/bootstrap-admin.js ./
COPY backend/models/ ./models/
COPY backend/utils/ ./utils/
COPY --from=frontend /app/dist/ /app/dist/
USER node
CMD ["node", "server.js"]
