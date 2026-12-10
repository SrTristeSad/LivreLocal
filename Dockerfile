FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY web ./web
RUN mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
USER node
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/app/data/livrelocal.sqlite
EXPOSE 3000
CMD ["node","server/index.mjs"]
